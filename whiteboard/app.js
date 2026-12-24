// ============================================================
// orOS Whiteboard — the app inside the shell frame
// An endless board of sticky notes, text, shapes, arrows that join
// them, pen lines, pictures and frames. The data model, drawing and
// geometry live in core.js (WhiteboardCore); this file is the screen.
// Boot order (OROS_BIBLE.md Part VI "Boot sequence"):
//   load → applyI18n → wire → registerSync → inheritPalette →
//   watchPalette → render → take a pending deep link.
// Every change by the user is one call to commit(rows), which is one
// undo step: rows = { id: new object | null }. A drag shows its
// result through `draft` (screen only) and commits once at the end.
// The view (pan, zoom) and the chosen board are device-local prefs
// ("oros-whiteboard-prefs"), never synced.
// User text goes in with textContent (SVG <tspan>s, the editor's
// value); innerHTML only takes the fixed icon markup below.
// ============================================================
(function () {
  "use strict";

  var SCRIPT_V = "";
  (function () {
    var m = (document.currentScript && document.currentScript.src || "").match(/[?&]v=([^&#]+)/);
    SCRIPT_V = m ? m[1] : "";
    console.log("whiteboard/app.js v" + (SCRIPT_V || "?") + " boot");
  })();

  var APP_ID = "whiteboard";
  var STORAGE_KEY = "oros-whiteboard-data";
  var PREFS_KEY = "oros-whiteboard-prefs";
  var IMG_TOTAL = 2000000;                  // chars of all pictures together
  var SVGNS = "http://www.w3.org/2000/svg";
  var C = window.WhiteboardCore;
  var K = window.WhiteboardKit;

  // ---------- 1. Language (every string in English and Greek) ----------
  var STR = {
    en: {
      "app.name": "Whiteboard",
      "board.first": "My board", "board.untitled": "Untitled board", "board.new": "New board",
      "boards.title": "Boards", "boards.rename": "Rename", "boards.delete": "Delete board",
      "boards.name": "Name", "boards.create": "Create", "boards.save": "Save", "boards.none": "No boards yet.",
      "boards.count": "{n} items", "boards.delAsk": "Delete the board “{name}” and everything on it? This also deletes it on your other devices.",
      "boards.deleted": "Board deleted",
      "tool.select": "Select and move (V)", "tool.hand": "Move around (H)", "tool.note": "Sticky note (N)",
      "tool.text": "Text (T)", "tool.shape": "Shape (S)", "tool.arrow": "Arrow (A)", "tool.pen": "Pen (P)",
      "tool.frame": "Frame (F)",
      "btn.undo": "Undo (Ctrl+Z)", "btn.redo": "Redo (Ctrl+Y)", "btn.pic": "Add a picture", "btn.export": "Export",
      "btn.zoomIn": "Zoom in", "btn.zoomOut": "Zoom out", "btn.zoom100": "Zoom to 100%", "btn.fit": "Show everything",
      "ctx.color": "Colour", "ctx.shape": "Shape", "ctx.fill": "Fill", "ctx.dash": "Dashed line",
      "ctx.smaller": "Smaller text", "ctx.bigger": "Bigger text", "ctx.width": "Line width", "ctx.edit": "Edit text",
      "ctx.front": "Bring to front", "ctx.back": "Send to back", "ctx.dup": "Duplicate (Ctrl+D)", "ctx.del": "Delete",
      "ctx.exportFrame": "Export this frame",
      "c.yellow": "Yellow", "c.orange": "Orange", "c.pink": "Pink", "c.red": "Red", "c.purple": "Purple",
      "c.blue": "Blue", "c.teal": "Teal", "c.green": "Green", "c.gray": "Grey", "c.ink": "Black",
      "shp.rect": "Rectangle", "shp.round": "Rounded rectangle", "shp.ellipse": "Ellipse", "shp.diamond": "Diamond",
      "shp.tri": "Triangle", "f.none": "No fill", "f.soft": "Light fill", "f.solid": "Full colour",
      "ctx.route": "Line shape", "rt.line": "Straight", "rt.elbow": "Right angles, around shapes", "rt.curve": "Curved",
      "ctx.headA": "Start of the arrow", "ctx.headB": "End of the arrow",
      "hs.arrow": "Arrow", "hs.open": "Open arrow", "hs.tri": "Hollow triangle (UML: inherits)", "hs.dia": "Filled diamond (UML: made of)",
      "hs.odia": "Hollow diamond (UML: has)", "hs.dot": "Dot", "hs.none": "Nothing",
      "w.thin": "Thin", "w.mid": "Medium", "w.thick": "Thick", "w.marker": "Marker",
      "k.note": "Sticky note", "k.text": "Text", "k.shape": "Shape", "k.arrow": "Arrow", "k.pen": "Pen line",
      "k.image": "Picture", "k.frame": "Frame",
      "frame.name": "Frame", "edit.ph": "Write…",
      "hint.empty": "Pick a tool on the left, then tap the board. Drag an empty spot to move around; pinch or Ctrl + wheel to zoom.",
      "hint.arrow": "Drag from one object to another to join them.",
      "hint.pen": "Draw with your finger, pen or mouse. Choose Select (V) when you are done.",
      "board.label": "Board “{name}”, {n} items. Tab goes through them, Enter edits, arrow keys move.",
      "live.sel": "{kind} selected: {text}", "live.selN": "{n} items selected", "live.none": "Nothing selected",
      "exp.title": "Export", "exp.format": "Format", "exp.what": "What", "exp.all": "Whole board",
      "exp.sel": "Selection", "exp.frame": "This frame", "exp.bg": "Background", "exp.paper": "Paper", "exp.clear": "Transparent",
      "exp.save": "Save", "exp.files": "Save in Files", "close": "Close", "cancel": "Cancel",
      "exp.empty": "There is nothing on this board to export yet.",
      "toast.exported": "Exported", "toast.saved": "Saved in Files › Whiteboard",
      "toast.noFiles": "The Files app is not available here.", "toast.big": "Too big for a picture. Export a frame or a selection instead.",
      "toast.pdfFail": "The PDF could not be made.", "toast.picBad": "This picture could not be read.",
      "toast.picBudget": "The pictures on your boards have reached their limit. Remove a picture first.",
      "toast.undo": "Undo", "toast.deleted": "Deleted", "toast.nothingUndo": "Nothing to undo", "toast.nothingRedo": "Nothing to redo",
      "toast.limit": "This board is full (2000 items). Start a new board.",
      "send.note1": "Added 1 sticky note.", "send.notes": "Added {n} sticky notes.",
      "as.done": "The Assistant changed {n} things on {d} boards.", "as.done1": "The Assistant changed {n} things on the board.",
      "as.done0": "Nothing needed changing.", "as.bad": "The Assistant's request could not be read. Nothing was changed.",
      "as.undone": "The Assistant's change was undone.", "as.changed": "The board was changed since, so the Assistant's change was not undone.",
      "as.gone": "There is nothing left to undo.",
      "full": "This device is out of storage space. The change was not saved.",
      "drop": "Drop pictures here",
      "btn.more": "More",
      "m.vote": "Dot voting…", "m.results": "Voting results…", "m.timer": "Timer…", "m.tpl": "Templates…",
      "m.mind": "Bring in a mind map…", "m.send": "Send the notes to an app…", "m.lib": "Diagram shapes… (L)",
      "lib.title": "Diagram shapes", "lib.search": "Search the shapes", "lib.none": "No shape has that name.",
      "lib.how": "Tap a shape to put it in the middle of the screen.", "lib.howChange": "Tap a shape: the selected shapes become it.",
      "lib.added": "{name} added", "ctx.lib": "More shapes (L)",
      "m.lay": "Lay out the board…", "ctx.lay": "Lay out as a diagram", "ctx.align": "Align and space",
      "lay.tree.v": "Tree, top to bottom", "lay.tree.h": "Tree, left to right", "lay.flow.v": "Flow, top to bottom", "lay.flow.h": "Flow, left to right",
      "al.l": "Align left edges", "al.c": "Align centres", "al.r": "Align right edges", "al.t": "Align top edges", "al.m": "Align middles", "al.b": "Align bottom edges",
      "sp.h": "Same space across", "sp.v": "Same space down", "lay.same": "Already in place.",
      "m.drawio": "Open a draw.io or Visio file…", "m.mermaid": "Draw from Mermaid text…",
      "dio.added": "{n} boards from the file.", "dio.added1": "The file is open as a new board.", "dio.simpl": "{n} shapes came in as plain shapes.",
      "dio.skip": "{n} things were left out (pictures from the web, lines with no ends).", "dio.cut": "A page was cut at 2000 items.",
      "dio.bad": "This is not a draw.io or Visio (.vsdx) file Whiteboard can read.", "dio.vsd": "Old Visio .vsd files cannot be opened. Save it as .vsdx in Visio first.", "dio.big": "This file is too big.",
      "dio.old": "This browser cannot open compressed draw.io files. In draw.io, untick File › Properties › Compressed and save again.",
      "mmd.title": "Draw from Mermaid text", "mmd.lbl": "Mermaid flowchart",
      "mmd.hint": "Paste a flowchart, for example:\ngraph TD\n  A[Start] --> B{Paid?}\n  B -->|yes| C[Ship]\n  B -->|no| D[Remind]",
      "mmd.draw": "Draw", "mmd.bad": "Only Mermaid flowcharts can be drawn: the text starts with graph TD or flowchart LR.",
      "mmd.added": "{n} boxes drawn", "mmd.cut": "Cut at 500 boxes.",
      "lib.classTx": "Name\n--\n+ attribute: Type\n--\n+ method()", "lib.ifaceTx": "Name\n--\n+ method()",
      "lib.g.flow": "Flowchart", "lib.g.org": "Org chart", "lib.g.uml": "UML", "lib.g.basic": "Basic shapes", "lib.g.net": "Network and IT",
      "sym.process": "Process step", "sym.decision": "Decision", "sym.terminator": "Start or end", "sym.data": "Data (input or output)", "sym.document": "Document", "sym.documents": "Several documents", "sym.predefined": "Predefined process", "sym.manual-input": "Manual input", "sym.manual-op": "Manual operation", "sym.preparation": "Preparation", "sym.database": "Database", "sym.delay": "Delay", "sym.off-page": "Link to another page", "sym.connector": "Connector", "sym.merge": "Merge", "sym.person": "Person card", "sym.unit": "Team or department", "sym.class": "UML class", "sym.interface": "UML interface", "sym.actor": "Actor", "sym.usecase": "Use case", "sym.package": "Package", "sym.component": "Component", "sym.comment": "Comment", "sym.node": "Node (device)", "sym.start": "Start point", "sym.end": "End point", "sym.hexagon": "Hexagon", "sym.octagon": "Octagon", "sym.star": "Star", "sym.cross": "Cross", "sym.arrow-right": "Block arrow", "sym.arrow-both": "Double block arrow", "sym.cloud": "Cloud", "sym.callout": "Speech bubble", "sym.server": "Server", "sym.router": "Router", "sym.switch": "Network switch", "sym.firewall": "Firewall", "sym.internet": "Internet", "sym.laptop": "Laptop", "sym.desktop": "Desktop computer", "sym.phone": "Phone", "sym.tablet": "Tablet", "sym.db-server": "Database server", "sym.storage": "Storage", "sym.user": "User", "sym.printer": "Printer", "sym.wifi": "Wi-Fi access point",
      "ctx.send": "Send to an app…", "ctx.atelier": "Open in Atelier",
      "vote.title": "Dot voting", "vote.per": "Dots for each person",
      "vote.how": "Tap a note, shape, text or picture to put one of your dots on it; tap your dot again to take it back. When you are done, hand over the device and tap Next person: they get dots of another colour.",
      "vote.start": "Start voting", "vote.left": "{n} of {per} dots left", "vote.none": "No dots left. Tap one of yours to take it back.",
      "vote.next": "Next person", "vote.results": "Results", "vote.done": "Done", "vote.person": "Person {n}",
      "vote.miss": "Tap a note, shape, text or picture.",
      "res.title": "Voting results", "res.empty": "No votes on this board yet.", "res.n": "{n} votes", "res.n1": "1 vote",
      "res.clear": "Remove all dots", "res.cleared": "Dots removed", "res.send": "Send to an app…",
      "res.picture": "Picture", "res.noText": "(no text)",
      "tm.title": "Timer", "tm.min": "Minutes", "tm.start": "Start", "tm.pause": "Pause", "tm.resume": "Go on",
      "tm.add": "One more minute", "tm.stop": "Stop the timer", "tm.up": "Time is up", "tm.label": "Timer: {left} left",
      "tm.preset": "{n} min",
      "tpl.title": "Templates", "tpl.added": "Template added",
      "tpl.brainstorm": "Brainstorm", "tpl.brainstorm.d": "A topic in the middle with room for ideas around it.",
      "tpl.retro": "Retrospective", "tpl.retro.d": "What went well, what to improve and what we do next.",
      "tpl.swot": "SWOT", "tpl.swot.d": "Strengths, weaknesses, opportunities and threats.",
      "tpl.roadmap": "Roadmap", "tpl.roadmap.d": "Now, next and later on a time line.",
      "tpl.topic": "Our topic", "tpl.well": "What went well", "tpl.better": "What to improve", "tpl.actions": "What we do next",
      "tpl.s": "Strengths", "tpl.w": "Weaknesses", "tpl.o": "Opportunities", "tpl.t": "Threats",
      "tpl.now": "Now", "tpl.next": "Next", "tpl.later": "Later", "tpl.time": "Time",
      "mm.title": "Bring in a mind map", "mm.none": "There are no mind maps on this device yet. Make one in Mind map first.",
      "mm.count": "{n} ideas", "mm.untitled": "Mind map without a title", "mm.added": "{n} ideas brought in",
      "mm.cut": "Only the first {n} ideas were brought in.", "mm.fail": "The mind maps could not be read.",
      "send.none": "Sending to other apps works inside orOS.", "send.empty": "There are no notes with words to send.",
      "at.none": "Atelier is not installed here.", "at.making": "Making the picture…", "at.done": "Opened in Atelier as a new design",
      "at.fail": "The frame could not go to Atelier.", "at.nofs": "Atelier needs the orOS disk, which is not available here."
    },
    el: {
      "app.name": "Πίνακας ιδεών",
      "board.first": "Ο πίνακάς μου", "board.untitled": "Πίνακας χωρίς όνομα", "board.new": "Νέος πίνακας",
      "boards.title": "Πίνακες", "boards.rename": "Μετονομασία", "boards.delete": "Διαγραφή πίνακα",
      "boards.name": "Όνομα", "boards.create": "Δημιουργία", "boards.save": "Αποθήκευση", "boards.none": "Δεν υπάρχουν πίνακες ακόμα.",
      "boards.count": "{n} στοιχεία", "boards.delAsk": "Να διαγραφεί ο πίνακας «{name}» και ό,τι έχει; Διαγράφεται και στις άλλες συσκευές σου.",
      "boards.deleted": "Ο πίνακας διαγράφηκε",
      "tool.select": "Επιλογή και μετακίνηση (V)", "tool.hand": "Μετακίνηση στον πίνακα (H)", "tool.note": "Αυτοκόλλητο (N)",
      "tool.text": "Κείμενο (T)", "tool.shape": "Σχήμα (S)", "tool.arrow": "Βέλος (A)", "tool.pen": "Μολύβι (P)",
      "tool.frame": "Πλαίσιο (F)",
      "btn.undo": "Αναίρεση (Ctrl+Z)", "btn.redo": "Επανάληψη (Ctrl+Y)", "btn.pic": "Προσθήκη εικόνας", "btn.export": "Εξαγωγή",
      "btn.zoomIn": "Μεγέθυνση", "btn.zoomOut": "Σμίκρυνση", "btn.zoom100": "Ζουμ στο 100%", "btn.fit": "Δείξε τα όλα",
      "ctx.color": "Χρώμα", "ctx.shape": "Σχήμα", "ctx.fill": "Γέμισμα", "ctx.dash": "Διακεκομμένη γραμμή",
      "ctx.smaller": "Μικρότερο κείμενο", "ctx.bigger": "Μεγαλύτερο κείμενο", "ctx.width": "Πάχος γραμμής", "ctx.edit": "Επεξεργασία κειμένου",
      "ctx.front": "Μπροστά απ' όλα", "ctx.back": "Πίσω απ' όλα", "ctx.dup": "Διπλότυπο (Ctrl+D)", "ctx.del": "Διαγραφή",
      "ctx.exportFrame": "Εξαγωγή αυτού του πλαισίου",
      "c.yellow": "Κίτρινο", "c.orange": "Πορτοκαλί", "c.pink": "Ροζ", "c.red": "Κόκκινο", "c.purple": "Μωβ",
      "c.blue": "Μπλε", "c.teal": "Γαλαζοπράσινο", "c.green": "Πράσινο", "c.gray": "Γκρι", "c.ink": "Μαύρο",
      "shp.rect": "Ορθογώνιο", "shp.round": "Στρογγυλεμένο ορθογώνιο", "shp.ellipse": "Έλλειψη", "shp.diamond": "Ρόμβος",
      "shp.tri": "Τρίγωνο", "f.none": "Χωρίς γέμισμα", "f.soft": "Απαλό γέμισμα", "f.solid": "Γεμάτο χρώμα",
      "ctx.route": "Μορφή γραμμής", "rt.line": "Ευθεία", "rt.elbow": "Σε ορθές γωνίες, γύρω από τα σχήματα", "rt.curve": "Καμπύλη",
      "ctx.headA": "Αρχή του βέλους", "ctx.headB": "Τέλος του βέλους",
      "hs.arrow": "Βέλος", "hs.open": "Ανοιχτό βέλος", "hs.tri": "Κενό τρίγωνο (UML: κληρονομεί)", "hs.dia": "Γεμάτος ρόμβος (UML: αποτελείται από)",
      "hs.odia": "Κενός ρόμβος (UML: έχει)", "hs.dot": "Τελεία", "hs.none": "Τίποτα",
      "w.thin": "Λεπτό", "w.mid": "Μεσαίο", "w.thick": "Χοντρό", "w.marker": "Μαρκαδόρος",
      "k.note": "Αυτοκόλλητο", "k.text": "Κείμενο", "k.shape": "Σχήμα", "k.arrow": "Βέλος", "k.pen": "Γραμμή μολυβιού",
      "k.image": "Εικόνα", "k.frame": "Πλαίσιο",
      "frame.name": "Πλαίσιο", "edit.ph": "Γράψε…",
      "hint.empty": "Διάλεξε ένα εργαλείο αριστερά και πάτησε στον πίνακα. Σύρε ένα κενό σημείο για να κινηθείς· τσίμπημα ή Ctrl + ροδέλα για ζουμ.",
      "hint.arrow": "Σύρε από ένα αντικείμενο σε άλλο για να τα ενώσεις.",
      "hint.pen": "Ζωγράφισε με το δάχτυλο, τη γραφίδα ή το ποντίκι. Διάλεξε Επιλογή (V) όταν τελειώσεις.",
      "board.label": "Πίνακας «{name}», {n} στοιχεία. Το Tab περνά από το ένα στο άλλο, το Enter ανοίγει το κείμενο, τα βελάκια μετακινούν.",
      "live.sel": "Επιλέχθηκε {kind}: {text}", "live.selN": "Επιλέχθηκαν {n} στοιχεία", "live.none": "Δεν υπάρχει επιλογή",
      "exp.title": "Εξαγωγή", "exp.format": "Μορφή", "exp.what": "Τι", "exp.all": "Όλος ο πίνακας",
      "exp.sel": "Η επιλογή", "exp.frame": "Αυτό το πλαίσιο", "exp.bg": "Φόντο", "exp.paper": "Χαρτί", "exp.clear": "Διάφανο",
      "exp.save": "Αποθήκευση", "exp.files": "Αποθήκευση στα Αρχεία", "close": "Κλείσιμο", "cancel": "Άκυρο",
      "exp.empty": "Δεν υπάρχει ακόμα τίποτα σε αυτόν τον πίνακα για εξαγωγή.",
      "toast.exported": "Η εξαγωγή έγινε", "toast.saved": "Αποθηκεύτηκε στα Αρχεία › Whiteboard",
      "toast.noFiles": "Η εφαρμογή Αρχεία δεν είναι διαθέσιμη εδώ.", "toast.big": "Πολύ μεγάλο για εικόνα. Κάνε εξαγωγή ενός πλαισίου ή μιας επιλογής.",
      "toast.pdfFail": "Το PDF δεν φτιάχτηκε.", "toast.picBad": "Αυτή η εικόνα δεν διαβάστηκε.",
      "toast.picBudget": "Οι εικόνες στους πίνακές σου έφτασαν το όριο. Αφαίρεσε πρώτα μια εικόνα.",
      "toast.undo": "Αναίρεση", "toast.deleted": "Διαγράφηκε", "toast.nothingUndo": "Δεν υπάρχει κάτι για αναίρεση", "toast.nothingRedo": "Δεν υπάρχει κάτι για επανάληψη",
      "toast.limit": "Ο πίνακας γέμισε (2000 στοιχεία). Ξεκίνα νέο πίνακα.",
      "send.note1": "Προστέθηκε 1 αυτοκόλλητο.", "send.notes": "Προστέθηκαν {n} αυτοκόλλητα.",
      "as.done": "Ο Βοηθός άλλαξε {n} στοιχεία σε {d} πίνακες.", "as.done1": "Ο Βοηθός άλλαξε {n} στοιχεία στον πίνακα.",
      "as.done0": "Δεν χρειάστηκε καμία αλλαγή.", "as.bad": "Το αίτημα του Βοηθού δεν διαβάστηκε. Δεν άλλαξε τίποτα.",
      "as.undone": "Η αλλαγή του Βοηθού αναιρέθηκε.", "as.changed": "Ο πίνακας άλλαξε στο μεταξύ, γι' αυτό η αλλαγή του Βοηθού δεν αναιρέθηκε.",
      "as.gone": "Δεν έμεινε κάτι για αναίρεση.",
      "full": "Ο χώρος αποθήκευσης της συσκευής γέμισε. Η αλλαγή δεν αποθηκεύτηκε.",
      "drop": "Άφησε εδώ τις εικόνες",
      "btn.more": "Περισσότερα",
      "m.vote": "Ψηφοφορία με κουκκίδες…", "m.results": "Αποτελέσματα ψηφοφορίας…", "m.timer": "Χρονόμετρο…", "m.tpl": "Πρότυπα…",
      "m.mind": "Εισαγωγή νοητικού χάρτη…", "m.send": "Αποστολή των σημειώσεων σε εφαρμογή…", "m.lib": "Σχήματα διαγραμμάτων… (L)",
      "lib.title": "Σχήματα διαγραμμάτων", "lib.search": "Αναζήτηση σχημάτων", "lib.none": "Κανένα σχήμα δεν έχει αυτό το όνομα.",
      "lib.how": "Άγγιξε ένα σχήμα για να μπει στη μέση της οθόνης.", "lib.howChange": "Άγγιξε ένα σχήμα: τα επιλεγμένα σχήματα γίνονται αυτό.",
      "lib.added": "Προστέθηκε: {name}", "ctx.lib": "Περισσότερα σχήματα (L)",
      "m.lay": "Τακτοποίηση πίνακα…", "ctx.lay": "Τακτοποίηση ως διάγραμμα", "ctx.align": "Στοίχιση και ίσες αποστάσεις",
      "lay.tree.v": "Δέντρο, από πάνω προς τα κάτω", "lay.tree.h": "Δέντρο, από αριστερά προς τα δεξιά", "lay.flow.v": "Ροή, από πάνω προς τα κάτω", "lay.flow.h": "Ροή, από αριστερά προς τα δεξιά",
      "al.l": "Στοίχιση αριστερών άκρων", "al.c": "Στοίχιση κέντρων", "al.r": "Στοίχιση δεξιών άκρων", "al.t": "Στοίχιση πάνω άκρων", "al.m": "Στοίχιση στη μέση", "al.b": "Στοίχιση κάτω άκρων",
      "sp.h": "Ίση απόσταση οριζόντια", "sp.v": "Ίση απόσταση κάθετα", "lay.same": "Είναι ήδη στη θέση τους.",
      "m.drawio": "Άνοιγμα αρχείου draw.io ή Visio…", "m.mermaid": "Σχεδίαση από κείμενο Mermaid…",
      "dio.added": "{n} πίνακες από το αρχείο.", "dio.added1": "Το αρχείο άνοιξε ως νέος πίνακας.", "dio.simpl": "{n} σχήματα μπήκαν ως απλά σχήματα.",
      "dio.skip": "{n} στοιχεία έμειναν έξω (εικόνες από το διαδίκτυο, γραμμές χωρίς άκρες).", "dio.cut": "Μια σελίδα κόπηκε στα 2000 στοιχεία.",
      "dio.bad": "Αυτό δεν είναι αρχείο draw.io ή Visio (.vsdx) που μπορεί να διαβάσει ο Πίνακας ιδεών.", "dio.vsd": "Τα παλιά αρχεία Visio .vsd δεν ανοίγουν. Αποθήκευσέ το πρώτα ως .vsdx στο Visio.", "dio.big": "Το αρχείο είναι πολύ μεγάλο.",
      "dio.old": "Αυτός ο περιηγητής δεν ανοίγει συμπιεσμένα αρχεία draw.io. Στο draw.io, βγάλε το τικ από Αρχείο › Ιδιότητες › Συμπιεσμένο και αποθήκευσε ξανά.",
      "mmd.title": "Σχεδίαση από κείμενο Mermaid", "mmd.lbl": "Διάγραμμα ροής Mermaid",
      "mmd.hint": "Επικόλλησε ένα διάγραμμα ροής, για παράδειγμα:\ngraph TD\n  A[Αρχή] --> B{Πληρώθηκε;}\n  B -->|ναι| C[Αποστολή]\n  B -->|όχι| D[Υπενθύμιση]",
      "mmd.draw": "Σχεδίαση", "mmd.bad": "Σχεδιάζονται μόνο διαγράμματα ροής Mermaid: το κείμενο αρχίζει με graph TD ή flowchart LR.",
      "mmd.added": "Σχεδιάστηκαν {n} κουτιά", "mmd.cut": "Κόπηκε στα 500 κουτιά.",
      "lib.classTx": "Όνομα\n--\n+ ιδιότητα: Τύπος\n--\n+ μέθοδος()", "lib.ifaceTx": "Όνομα\n--\n+ μέθοδος()",
      "lib.g.flow": "Διάγραμμα ροής", "lib.g.org": "Οργανόγραμμα", "lib.g.uml": "UML", "lib.g.basic": "Βασικά σχήματα", "lib.g.net": "Δίκτυα και υποδομές",
      "sym.process": "Βήμα διαδικασίας", "sym.decision": "Απόφαση", "sym.terminator": "Αρχή ή τέλος", "sym.data": "Δεδομένα (είσοδος ή έξοδος)", "sym.document": "Έγγραφο", "sym.documents": "Πολλά έγγραφα", "sym.predefined": "Προκαθορισμένη διαδικασία", "sym.manual-input": "Χειροκίνητη εισαγωγή", "sym.manual-op": "Χειροκίνητη ενέργεια", "sym.preparation": "Προετοιμασία", "sym.database": "Βάση δεδομένων", "sym.delay": "Καθυστέρηση", "sym.off-page": "Σύνδεση με άλλη σελίδα", "sym.connector": "Σημείο σύνδεσης", "sym.merge": "Συγχώνευση", "sym.person": "Κάρτα προσώπου", "sym.unit": "Ομάδα ή τμήμα", "sym.class": "Κλάση UML", "sym.interface": "Διεπαφή UML", "sym.actor": "Χειριστής", "sym.usecase": "Περίπτωση χρήσης", "sym.package": "Πακέτο", "sym.component": "Στοιχείο λογισμικού", "sym.comment": "Σχόλιο", "sym.node": "Κόμβος (συσκευή)", "sym.start": "Σημείο έναρξης", "sym.end": "Σημείο τέλους", "sym.hexagon": "Εξάγωνο", "sym.octagon": "Οκτάγωνο", "sym.star": "Αστέρι", "sym.cross": "Σταυρός", "sym.arrow-right": "Βέλος-μπλοκ", "sym.arrow-both": "Διπλό βέλος-μπλοκ", "sym.cloud": "Σύννεφο", "sym.callout": "Συννεφάκι λόγου", "sym.server": "Διακομιστής", "sym.router": "Δρομολογητής", "sym.switch": "Μεταγωγέας δικτύου", "sym.firewall": "Τείχος προστασίας", "sym.internet": "Διαδίκτυο", "sym.laptop": "Φορητός υπολογιστής", "sym.desktop": "Επιτραπέζιος υπολογιστής", "sym.phone": "Κινητό", "sym.tablet": "Tablet", "sym.db-server": "Διακομιστής βάσης δεδομένων", "sym.storage": "Αποθηκευτικός χώρος", "sym.user": "Χρήστης", "sym.printer": "Εκτυπωτής", "sym.wifi": "Σημείο πρόσβασης Wi-Fi",
      "ctx.send": "Αποστολή σε εφαρμογή…", "ctx.atelier": "Άνοιγμα στο Atelier",
      "vote.title": "Ψηφοφορία με κουκκίδες", "vote.per": "Κουκκίδες για κάθε άτομο",
      "vote.how": "Πάτησε ένα αυτοκόλλητο, σχήμα, κείμενο ή εικόνα για να βάλεις μια κουκκίδα σου· πάτησε ξανά την κουκκίδα σου για να την πάρεις πίσω. Όταν τελειώσεις, δώσε τη συσκευή στον επόμενο και πάτησε Επόμενο άτομο: παίρνει κουκκίδες άλλου χρώματος.",
      "vote.start": "Έναρξη ψηφοφορίας", "vote.left": "Απομένουν {n} από {per} κουκκίδες", "vote.none": "Δεν απομένουν κουκκίδες. Πάτησε μια δική σου για να την πάρεις πίσω.",
      "vote.next": "Επόμενο άτομο", "vote.results": "Αποτελέσματα", "vote.done": "Τέλος", "vote.person": "Άτομο {n}",
      "vote.miss": "Πάτησε ένα αυτοκόλλητο, σχήμα, κείμενο ή εικόνα.",
      "res.title": "Αποτελέσματα ψηφοφορίας", "res.empty": "Δεν υπάρχουν ακόμα ψήφοι σε αυτόν τον πίνακα.", "res.n": "{n} ψήφοι", "res.n1": "1 ψήφος",
      "res.clear": "Αφαίρεση όλων των κουκκίδων", "res.cleared": "Οι κουκκίδες αφαιρέθηκαν", "res.send": "Αποστολή σε εφαρμογή…",
      "res.picture": "Εικόνα", "res.noText": "(χωρίς κείμενο)",
      "tm.title": "Χρονόμετρο", "tm.min": "Λεπτά", "tm.start": "Έναρξη", "tm.pause": "Παύση", "tm.resume": "Συνέχεια",
      "tm.add": "Ένα λεπτό ακόμα", "tm.stop": "Διακοπή χρονομέτρου", "tm.up": "Ο χρόνος τελείωσε", "tm.label": "Χρονόμετρο: απομένουν {left}",
      "tm.preset": "{n} λεπ.",
      "tpl.title": "Πρότυπα", "tpl.added": "Το πρότυπο προστέθηκε",
      "tpl.brainstorm": "Καταιγισμός ιδεών", "tpl.brainstorm.d": "Ένα θέμα στη μέση και χώρος για ιδέες γύρω του.",
      "tpl.retro": "Αναδρομή", "tpl.retro.d": "Τι πήγε καλά, τι να βελτιώσουμε και τι κάνουμε μετά.",
      "tpl.swot": "SWOT", "tpl.swot.d": "Δυνάμεις, αδυναμίες, ευκαιρίες και απειλές.",
      "tpl.roadmap": "Χάρτης πορείας", "tpl.roadmap.d": "Τώρα, μετά και αργότερα σε μια γραμμή χρόνου.",
      "tpl.topic": "Το θέμα μας", "tpl.well": "Τι πήγε καλά", "tpl.better": "Τι να βελτιώσουμε", "tpl.actions": "Τι κάνουμε μετά",
      "tpl.s": "Δυνάμεις", "tpl.w": "Αδυναμίες", "tpl.o": "Ευκαιρίες", "tpl.t": "Απειλές",
      "tpl.now": "Τώρα", "tpl.next": "Μετά", "tpl.later": "Αργότερα", "tpl.time": "Χρόνος",
      "mm.title": "Εισαγωγή νοητικού χάρτη", "mm.none": "Δεν υπάρχουν ακόμα νοητικοί χάρτες σε αυτή τη συσκευή. Φτιάξε πρώτα έναν στο Mind map.",
      "mm.count": "{n} ιδέες", "mm.untitled": "Νοητικός χάρτης χωρίς τίτλο", "mm.added": "Μπήκαν {n} ιδέες",
      "mm.cut": "Μπήκαν μόνο οι πρώτες {n} ιδέες.", "mm.fail": "Οι νοητικοί χάρτες δεν διαβάστηκαν.",
      "send.none": "Η αποστολή σε άλλες εφαρμογές γίνεται μέσα στο orOS.", "send.empty": "Δεν υπάρχουν σημειώσεις με λέξεις για αποστολή.",
      "at.none": "Το Atelier δεν είναι εγκατεστημένο εδώ.", "at.making": "Φτιάχνεται η εικόνα…", "at.done": "Άνοιξε στο Atelier ως νέο σχέδιο",
      "at.fail": "Το πλαίσιο δεν πήγε στο Atelier.", "at.nofs": "Το Atelier χρειάζεται τον δίσκο του orOS, που δεν είναι διαθέσιμος εδώ."
    }
  };

  function appLang() {
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") || (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = appLang();
  if (window.orosI18n) window.orosI18n.table(STR, APP_ID, LANG);   // other languages: translators' packs
  function t(k, vars) {
    var s = (STR[LANG] || STR.en)[k] || STR.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }

  // ---------- 2. Data: local first, then sync ----------
  var data = C.empty();
  var prefs = { board: "", views: {}, tool: "select", note: "yellow", shape: "rect", line: "ink", route: "line", pen: "ink", sw: 3, bg: "paper", fmt: "png",
    votes: 5, timer: { end: 0, left: 0, dur: 0 } };

  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }

  function load() {
    try { data = C.normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null")); }
    catch (e) { data = C.empty(); }
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (p && typeof p === "object") Object.keys(prefs).forEach(function (k) {
        if (p[k] !== undefined && typeof p[k] === typeof prefs[k]) prefs[k] = p[k];
      });
    } catch (e) { /* defaults */ }
    if (["select", "hand", "pen"].indexOf(prefs.tool) < 0) prefs.tool = "select";
    if (C.ROUTES.indexOf(prefs.route) < 0) prefs.route = "line";
    prefs.votes = Math.max(1, Math.min(K.MAX_VOTES, Math.round(+prefs.votes) || 5));
    var tm = prefs.timer || {};
    function msOk(v) { return typeof v === "number" && isFinite(v) && v >= 0 ? v : 0; }
    prefs.timer = { end: msOk(tm.end), left: msOk(tm.left), dur: msOk(tm.dur) };
  }

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, C.serialize(data)); return true; }
    catch (e) { toast(t("full")); return false; }
  }
  var prefsTimer = 0;
  function savePrefs() {
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(function () {
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* not kept */ }
    }, 300);
  }

  // Every edit by the user ends here: write, then tell sync.
  function save(next) {
    var before = data;
    data = next;
    if (!persist()) { data = before; render(); return false; }
    var api = syncApi();
    if (api && typeof api.markDirty === "function") api.markDirty();
    render();
    return true;
  }

  function sliceGet() { return C.normalize(data); }
  function sliceSet(incoming) {
    var merged = C.merge(data, incoming);
    if (C.serialize(merged) === C.serialize(data)) return;
    data = merged;
    persist();
    if (board ? !C.board(data, board) : !!firstBoard()) openBoard(firstBoard());
    sel = sel.filter(function (id) { return !!objById(id); });
    render();
  }

  function registerSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    try { api.registerSlice(APP_ID, sliceGet, sliceSet, STORAGE_KEY, C.merge); }   // 5 args, always
    catch (e) { /* engine busy: the next boot registers again */ }
  }

  // ---------- 3. Palette: follow the shell's theme and skin (G3) ----------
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
  function ic(p) {
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + "</svg>";
  }
  var ICONS = {
    select: ic('<path d="M5 3l6 16 2.2-6.8L20 10z"/>'),
    hand: ic('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v7.5a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3.3 14a1.5 1.5 0 0 1 2.4-1.8L8 15"/>'),
    note: ic('<path d="M4 4h16v10l-6 6H4z"/><path d="M14 20v-6h6"/>'),
    text: ic('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
    shape: ic('<rect x="3" y="3" width="10" height="10" rx="1"/><circle cx="16" cy="16" r="5"/>'),
    arrow: ic('<path d="M5 19L19 5M10 5h9v9"/>'),
    pen: ic('<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>'),
    frame: ic('<path d="M7 3v18M17 3v18M3 7h18M3 17h18"/>'),
    image: ic('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>'),
    undo: ic('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
    redo: ic('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
    exp: ic('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
    plus: ic('<path d="M12 5v14M5 12h14"/>'),
    minus: ic('<path d="M5 12h14"/>'),
    fit: ic('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
    trash: ic('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
    dup: ic('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
    front: ic('<rect x="9" y="9" width="11" height="11" rx="1" fill="currentColor"/><path d="M15 5V4H4v11h1"/>'),
    back: ic('<rect x="4" y="4" width="11" height="11" rx="1" fill="currentColor"/><path d="M19 9h1v11H9v-1"/>'),
    edit: ic('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
    dash: ic('<path d="M3 12h4M10 12h4M17 12h4"/>'),
    big: ic('<path d="M4 18L9 6l5 12M6 14h6M17 8v6M14 11h6"/>'),
    small: ic('<path d="M4 18L9 6l5 12M6 14h6M14 11h6"/>'),
    width: ic('<path d="M4 6h16" stroke-width="1"/><path d="M4 12h16" stroke-width="2.5"/><path d="M4 18h16" stroke-width="4"/>'),
    caret: ic('<path d="M6 9l6 6 6-6"/>'),
    boards: ic('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
    rename: ic('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
    s_rect: ic('<rect x="4" y="6" width="16" height="12"/>'),
    s_round: ic('<rect x="4" y="6" width="16" height="12" rx="4"/>'),
    s_ellipse: ic('<ellipse cx="12" cy="12" rx="9" ry="6"/>'),
    s_diamond: ic('<path d="M12 3l9 9-9 9-9-9z"/>'),
    s_tri: ic('<path d="M12 4l9 16H3z"/>'),
    r_line: ic('<path d="M4 19L20 5"/>'),
    r_elbow: ic('<path d="M4 19h8V5h8"/>'),
    r_curve: ic('<path d="M4 19C12 19 12 5 20 5"/>'),
    hs_arrow: ic('<path d="M3 12h13"/><path d="M14 7l7 5-7 5z" fill="currentColor"/>'),
    hs_open: ic('<path d="M3 12h18M14 6l7 6-7 6"/>'),
    hs_tri: ic('<path d="M3 12h11"/><path d="M14 6l7 6-7 6z"/>'),
    hs_dia: ic('<path d="M3 12h9"/><path d="M12 12l4.5-4 4.5 4-4.5 4z" fill="currentColor"/>'),
    hs_odia: ic('<path d="M3 12h9"/><path d="M12 12l4.5-4 4.5 4-4.5 4z"/>'),
    hs_dot: ic('<path d="M3 12h13"/><circle cx="18" cy="12" r="3" fill="currentColor"/>'),
    hs_none: ic('<path d="M3 12h18"/>'),
    f_none: ic('<rect x="4" y="5" width="16" height="14" rx="2"/>'),
    f_soft: ic('<rect x="4" y="5" width="16" height="14" rx="2" fill="currentColor" fill-opacity=".3"/>'),
    f_solid: ic('<rect x="4" y="5" width="16" height="14" rx="2" fill="currentColor"/>'),
    more: ic('<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>'),
    vote: ic('<circle cx="8" cy="9" r="3" fill="currentColor"/><circle cx="16" cy="9" r="3"/><circle cx="12" cy="16" r="3" fill="currentColor"/>'),
    timer: ic('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>'),
    tpl: ic('<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="18" height="8" rx="1"/>'),
    mind: ic('<circle cx="12" cy="12" r="3"/><circle cx="4" cy="5" r="2"/><circle cx="20" cy="5" r="2"/><circle cx="4" cy="19" r="2"/><circle cx="20" cy="19" r="2"/><path d="M6 6l4 4M18 6l-4 4M6 18l4-4M18 18l-4-4"/>'),
    send: ic('<path d="M4 12l16-8-6 16-3-7z"/><path d="M11 13l9-9"/>'),
    atelier: ic('<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5S14 15 15 15h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>'),
    pause: ic('<path d="M9 5v14M15 5v14"/>'),
    play: ic('<path d="M7 5l12 7-12 7z"/>'),
    close: ic('<path d="M6 6l12 12M18 6L6 18"/>'),
    next: ic('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    lib: ic('<rect x="3" y="3" width="8" height="6" rx="1"/><path d="M17 2.5l4.5 4.5-4.5 4.5-4.5-4.5z"/><circle cx="7" cy="17" r="4"/><path d="M13.5 13.5h7v7h-7z"/>'),
    search: ic('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
    lay: ic('<rect x="9" y="3" width="6" height="4" rx="1"/><rect x="3" y="17" width="6" height="4" rx="1"/><rect x="15" y="17" width="6" height="4" rx="1"/><path d="M12 7v5M6 17v-5h12v5"/>'),
    align: ic('<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/>'),
    al_l: ic('<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/>'),
    al_c: ic('<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>'),
    al_r: ic('<path d="M20 3v18"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="10" y="14" width="7" height="4" rx="1"/>'),
    al_t: ic('<path d="M3 4h18"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="7" rx="1"/>'),
    al_m: ic('<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>'),
    al_b: ic('<path d="M3 20h18"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="10" width="4" height="7" rx="1"/>'),
    sp_h: ic('<path d="M3 4v16M21 4v16"/><rect x="9" y="8" width="6" height="8" rx="1"/>'),
    sp_v: ic('<path d="M4 3h16M4 21h16"/><rect x="8" y="9" width="8" height="6" rx="1"/>')
  };
  function iconBtn(cls, icon, lbl, fn) {
    var b = el("button", cls);
    b.type = "button";
    b.innerHTML = ICONS[icon];                // static icon markup only
    b.setAttribute("aria-label", lbl);
    b.title = lbl;
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function textBtn(cls, lbl, fn) {
    var b = el("button", cls, lbl);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function setIcon(id, icon, lbl) {
    var b = $(id);
    b.innerHTML = ICONS[icon];                // static icon markup only
    b.setAttribute("aria-label", lbl);
    b.title = lbl;
  }

  var toastTimer = 0;
  function toast(msg, onUndo) {
    if (!onUndo) {
      try {
        var nt = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
        if (nt && typeof nt.transient === "function" && nt.transient({ ns: APP_ID, title: String(msg) })) return;
      } catch (e) { /* standalone */ }
    }
    var box = $("toast");
    box.textContent = "";
    box.appendChild(el("span", "", msg));
    if (onUndo) {
      var b = textBtn("toast-btn", t("toast.undo"), function () { box.classList.remove("show"); onUndo(); });
      box.appendChild(b);
    }
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, onUndo ? 6000 : 3000);
  }
  function say(msg) { var l = $("live"); l.textContent = ""; setTimeout(function () { l.textContent = msg; }, 30); }

  // Text widths for wrapping, with the same font the board draws in.
  var mctx = null, mcache = {};
  function measure(s, fs) {
    var key = fs + "|" + s;
    if (mcache[key] !== undefined) return mcache[key];
    if (!mctx) { try { mctx = document.createElement("canvas").getContext("2d"); } catch (e) { mctx = null; } }
    var w;
    if (mctx) { mctx.font = fs + "px " + C.FONT; w = mctx.measureText(s).width; }
    else w = s.length * fs * 0.56;
    if (Object.keys(mcache).length > 4000) mcache = {};
    mcache[key] = w;
    return w;
  }

  // ---------- 5. State ----------
  var board = "";                  // current board id ("" = none yet)
  var view = { x: 0, y: 0, s: 1 }; // screen = world * s + (x, y)
  var sel = [];                    // selected ids
  var tool = "select";
  var draft = {};                  // id → object | null, screen only
  var gesture = null;
  var editing = null;              // { id, obj (new), fresh }
  var hist = {};                   // board id → { u: [], r: [] }
  var clip = null;                 // copied objects (this tab only)
  var MAX_OBJS = 2000;

  function firstBoard() {
    var list = C.boards(data);
    if (!list.length) return "";
    if (prefs.board && C.board(data, prefs.board)) return prefs.board;
    return list.slice().sort(function (a, b) { return b.m - a.m; })[0].id;
  }
  function objs() { return board ? C.objsOf(data, board) : []; }
  function objById(id) {
    for (var i = 0; i < data.objs.length; i++) if (data.objs[i].id === id && data.objs[i].b === board) return data.objs[i];
    return null;
  }
  function cur(id) { return Object.prototype.hasOwnProperty.call(draft, id) ? draft[id] : objById(id); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function newId() { return C.uid(); }
  function H() { return hist[board] || (hist[board] = { u: [], r: [] }); }

  function openBoard(id) {
    if (board && view) { prefs.views[board] = { x: view.x, y: view.y, s: view.s }; }
    board = id || "";
    prefs.board = board;
    sel = [];
    draft = {};
    var v = board && prefs.views[board];
    if (v && typeof v.s === "number") view = { x: v.x, y: v.y, s: v.s };
    else { view = { x: 0, y: 0, s: 1 }; if (board) setTimeout(fit, 0); }
    savePrefs();
    render();
    contNote();
  }

  // CONT-1 W3: tell the shell which board is open (continue.js keeps the
  // reference and the name only, never the drawing). On opening, and once
  // at the first tap or key after the start: a sync re-render is not the
  // person opening the board.
  var contLive = false;   // nothing before the first tap or key: a restored item must not hide the other device's
  function contNote() {
    if (!contLive) return;
    try {
      var W = window.parent !== window ? window.parent.orosContinue : null;
      var b = W && board ? C.board(data, board) : null;
      if (b) W.note("whiteboard", { target: { board: b.id }, title: b.name || t("board.untitled") });
    } catch (e) {}
  }
  (function () {
    if (typeof document === "undefined") return;   // Node tests load parts of this file
    var once = function () {
      document.removeEventListener("pointerdown", once, true);
      document.removeEventListener("keydown", once, true);
      contLive = true;
      contNote();
    };
    document.addEventListener("pointerdown", once, true);
    document.addEventListener("keydown", once, true);
  })();

  // The board on first use: made with the first object, so opening
  // the app on a new device never adds an empty board to sync.
  function ensureBoard() {
    if (board && C.board(data, board)) return true;
    var id = newId();
    if (!save(C.putBoard(data, id, t("board.first"), Date.now()))) return false;
    board = id;
    prefs.board = id;
    savePrefs();
    return true;
  }

  // One undo step. rows = { id: object | null }.
  function commit(rows, noHist) {
    var ids = Object.keys(rows);
    if (!ids.length) return false;
    if (!ensureBoard()) return false;
    var before = {}, adds = 0;
    ids.forEach(function (id) {
      var o = objById(id);
      before[id] = o ? clone(o) : null;
      if (!o && rows[id]) adds++;
      if (rows[id]) rows[id].b = board;
    });
    if (adds && objs().length + adds > MAX_OBJS) { toast(t("toast.limit")); return false; }
    if (!save(C.apply(data, rows, Date.now()))) return false;
    if (!noHist) {
      var h = H();
      h.u.push({ before: before, after: clone(rows) });
      if (h.u.length > 100) h.u.shift();
      h.r = [];
    }
    updateButtons();
    return true;
  }
  function undo() {
    var h = H(), step = h.u.pop();
    if (!step) { toast(t("toast.nothingUndo")); return; }
    endEdit(true);
    if (commit(clone(step.before), true)) h.r.push(step);
    sel = sel.filter(function (id) { return !!objById(id); });
    render();
  }
  function redo() {
    var h = H(), step = h.r.pop();
    if (!step) { toast(t("toast.nothingRedo")); return; }
    endEdit(true);
    if (commit(clone(step.after), true)) h.u.push(step);
    sel = sel.filter(function (id) { return !!objById(id); });
    render();
  }

  // ---------- 6. Drawing ----------
  var cache = {};                  // id → { key, node }
  function keyOf(nd) {
    return JSON.stringify(nd, function (k, v) { return k === "href" ? v.length + ":" + v.slice(-40) : v; });
  }
  function build(nd) {
    var e = document.createElementNS(SVGNS, nd.tag);
    Object.keys(nd.a).forEach(function (k) { e.setAttribute(k, nd.a[k]); });
    if (nd.text !== undefined) e.textContent = nd.text;
    (nd.kids || []).forEach(function (k) { e.appendChild(build(k)); });
    return e;
  }

  var raf = 0;
  function render() {
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = 0; paint(); });
  }
  function paint() {
    var layer = $("objs"), list = objs();
    var nodes = C.scene(list, { measure: measure, live: true, draft: draft, frameName: t("frame.name") });
    var keep = {};
    nodes.forEach(function (nd, i) {
      var id = nd.a["data-id"], key = keyOf(nd), c = cache[id];
      if (!c || c.key !== key) {
        var e = build(nd);
        if (c && c.node.parentNode) c.node.parentNode.replaceChild(e, c.node);
        c = cache[id] = { key: key, node: e };
      }
      if (editing && editing.id === id) c.node.setAttribute("opacity", "0.25"); else c.node.removeAttribute("opacity");
      keep[id] = 1;
      if (layer.childNodes[i] !== c.node) layer.insertBefore(c.node, layer.childNodes[i] || null);
    });
    Object.keys(cache).forEach(function (id) {
      if (!keep[id]) { if (cache[id].node.parentNode) cache[id].node.parentNode.removeChild(cache[id].node); delete cache[id]; }
    });
    paintView();
    paintUi();
    paintVote();
    paintTimer();
    renderCtx();
    renderTools();
    updateButtons();
    var b = board && C.board(data, board);
    $("board-name").textContent = b ? (b.name || t("board.untitled")) : t("app.name");
    var hint = $("hint");
    var msg = !list.length && !gesture ? t("hint.empty") : tool === "arrow" && !gesture ? t("hint.arrow") :
      tool === "pen" && !gesture && !list.length ? t("hint.pen") : "";
    hint.textContent = msg;
    hint.hidden = !msg;
    $("svg").setAttribute("aria-label", t("board.label", { name: b ? b.name || t("board.untitled") : t("app.name"), n: list.length }));
  }
  function paintView() {
    $("vp").setAttribute("transform", "translate(" + view.x + " " + view.y + ") scale(" + view.s + ")");
    $("zoom-pct").textContent = Math.round(view.s * 100) + "%";
    var g = Math.max(8, 24 * view.s);
    var st = $("stage").style;
    st.backgroundSize = g + "px " + g + "px";
    st.backgroundPosition = view.x + "px " + view.y + "px";
    if (editing) placeEditor();
  }

  function sv(tag, a) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); });
    return e;
  }
  // Selection outlines and handles, drawn at a steady size on screen.
  function paintUi() {
    var ui = $("ui");
    ui.textContent = "";
    var list = objs().map(function (o) { return cur(o.id); }).filter(Boolean);
    Object.keys(draft).forEach(function (id) { if (draft[id] && !objById(id)) list.push(draft[id]); });
    var m = C.index(list), px = 1 / view.s, hs = (isTouch ? 11 : 7) * px;
    sel.forEach(function (id) {
      var o = m[id];
      if (!o) return;
      if (o.k === "arrow") {
        var e = C.ends(o, m);
        if (sel.length === 1) {
          [["a", e.a], ["b", e.b]].forEach(function (p) {
            ui.appendChild(sv("circle", { cx: p[1].x, cy: p[1].y, r: hs, "class": "hd", "data-h": p[0], "stroke-width": 1.5 * px }));
          });
        } else {
          ui.appendChild(sv("path", { d: C.routeD(C.route(o, m)), "class": "sel", "stroke-width": 6 * px, fill: "none" }));
        }
        return;
      }
      var b = C.box(o, m, measure);
      ui.appendChild(sv("rect", { x: b.x - 4 * px, y: b.y - 4 * px, width: b.w + 8 * px, height: b.h + 8 * px,
        "class": "sel", "stroke-width": 1.5 * px, "stroke-dasharray": (5 * px) + " " + (4 * px) }));
      if (sel.length === 1 && !gesture) {
        var hx = b.x + b.w + 4 * px, hy = b.y + b.h + 4 * px;
        if (o.k === "frame") { hx = o.x + o.w; hy = o.y + o.h; }
        ui.appendChild(sv("rect", { x: hx - hs, y: hy - hs, width: hs * 2, height: hs * 2, rx: 2 * px, "class": "hd", "data-h": "se", "stroke-width": 1.5 * px }));
      }
    });
    if (gesture && gesture.type === "marquee" && gesture.rect) {
      var r = gesture.rect;
      ui.appendChild(sv("rect", { x: r.x, y: r.y, width: r.w, height: r.h, "class": "marq", "stroke-width": px }));
    }
    if (gesture && gesture.type === "end" && gesture.target) {
      var to = m[gesture.target];
      if (to) { var tb = C.box(to, m, measure); ui.appendChild(sv("rect", { x: tb.x - 6 * px, y: tb.y - 6 * px, width: tb.w + 12 * px, height: tb.h + 12 * px, rx: 6 * px, "class": "snap", "stroke-width": 2 * px })); }
    }
  }

  // ---------- 7. View ----------
  function stageRect() { return $("svg").getBoundingClientRect(); }
  function toWorld(cx, cy) {
    var r = stageRect();
    return { x: (cx - r.left - view.x) / view.s, y: (cy - r.top - view.y) / view.s };
  }
  function zoomAt(f, cx, cy) {
    var r = stageRect(), s = Math.max(0.1, Math.min(4, view.s * f));
    var sx = cx === undefined ? r.width / 2 : cx - r.left, sy = cy === undefined ? r.height / 2 : cy - r.top;
    view.x = sx - (sx - view.x) * (s / view.s);
    view.y = sy - (sy - view.y) * (s / view.s);
    view.s = s;
    viewChanged();
  }
  function viewChanged() {
    if (board) { prefs.views[board] = { x: Math.round(view.x), y: Math.round(view.y), s: Math.round(view.s * 1000) / 1000 }; savePrefs(); }
    paintView();
    paintUi();
  }
  function fit() {
    var r = stageRect(), b = C.bounds(objs(), measure, 40);
    if (!b) { view = { x: r.width / 2, y: r.height / 2, s: 1 }; viewChanged(); return; }
    var s = Math.max(0.1, Math.min(1.5, (r.width - 80) / b.w, (r.height - 120) / b.h));
    view.s = s;
    view.x = r.width / 2 - (b.x + b.w / 2) * s;
    view.y = r.height / 2 - (b.y + b.h / 2) * s;
    viewChanged();
  }
  // Brings an object into view (deep links, Tab).
  function reveal(id, center) {
    var o = objById(id);
    if (!o) return;
    var r = stageRect(), b = C.box(o, C.index(objs()), measure);
    var sx = b.x * view.s + view.x, sy = b.y * view.s + view.y;
    if (center || sx < 60 || sy < 60 || sx + b.w * view.s > r.width - 20 || sy + b.h * view.s > r.height - 60) {
      if (center && view.s < 0.6) view.s = 1;
      view.x = r.width / 2 - (b.x + b.w / 2) * view.s;
      view.y = r.height / 2 - (b.y + b.h / 2) * view.s;
      viewChanged();
    }
  }

  // ---------- 8. Pointer gestures ----------
  var isTouch = false;
  var pts = {};                    // pointerId → { x, y }
  var lastTap = { id: "", at: 0 };

  function hitId(target) {
    var n = target && target.closest ? target.closest("[data-id]") : null;
    return n ? n.getAttribute("data-id") : "";
  }
  function objAtPoint(cx, cy, skip) {
    var list = document.elementsFromPoint ? document.elementsFromPoint(cx, cy) : [document.elementFromPoint(cx, cy)];
    for (var i = 0; i < list.length; i++) {
      var id = hitId(list[i]);
      if (!id || id === skip) continue;
      var o = cur(id);
      if (o && o.k !== "arrow" && o.k !== "pen") return id;
    }
    return "";
  }

  function onDown(e) {
    if (e.button !== undefined && e.button > 1) return;
    isTouch = e.pointerType === "touch" || e.pointerType === "pen";
    closePop();
    if (editing) { endEdit(); }
    $("svg").focus({ preventScroll: true });
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { $("svg").setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
    var ids = Object.keys(pts);
    if (ids.length === 2) {                  // a second finger: pinch, and drop what the first one started
      cancelGesture();
      var a = pts[ids[0]], b = pts[ids[1]];
      gesture = { type: "pinch", d: dist(a, b), mid: mid(a, b), view: { x: view.x, y: view.y, s: view.s } };
      return;
    }
    if (ids.length > 2) return;
    e.preventDefault();
    var w = toWorld(e.clientX, e.clientY);
    var start = { cx: e.clientX, cy: e.clientY, w: w, at: Date.now(), moved: false };
    var handle = e.target && e.target.getAttribute ? e.target.getAttribute("data-h") : "";
    if (e.button === 1 || tool === "hand" || spaceDown) { gesture = Object.assign(start, { type: "pan", view: { x: view.x, y: view.y } }); return; }
    if (handle && sel.length === 1) {
      var o = objById(sel[0]);
      if (o && (handle === "a" || handle === "b")) { gesture = Object.assign(start, { type: "end", id: o.id, end: handle, orig: clone(o) }); return; }
      if (o && handle === "se") { gesture = Object.assign(start, { type: "resize", id: o.id, orig: clone(o) }); return; }
    }
    var id = hitId(e.target);
    if (voting) { gesture = Object.assign(start, { type: "vote", view: { x: view.x, y: view.y } }); return; }
    if (tool === "select") {
      if (id) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          sel = sel.indexOf(id) >= 0 ? sel.filter(function (x) { return x !== id; }) : sel.concat([id]);
          announce();
          render();
          if (sel.indexOf(id) < 0) return;
        } else if (sel.indexOf(id) < 0) { sel = [id]; announce(); }
        gesture = Object.assign(start, { type: "move", ids: moveSet(sel), hit: id });
        render();
        return;
      }
      if (!e.shiftKey) { if (sel.length) { sel = []; announce(); } }
      gesture = isTouch && !e.shiftKey ? Object.assign(start, { type: "pan", view: { x: view.x, y: view.y } })
        : Object.assign(start, { type: "marquee", rect: null, base: e.shiftKey ? sel.slice() : [] });
      render();
      return;
    }
    if (tool === "note" || tool === "text") { gesture = Object.assign(start, { type: "tap", kind: tool }); return; }
    if (tool === "shape" || tool === "frame") {
      gesture = Object.assign(start, { type: "create", kind: tool, id: newId() });
      return;
    }
    if (tool === "arrow") {
      var from = objAtPoint(e.clientX, e.clientY, "");
      gesture = Object.assign(start, { type: "create", kind: "arrow", id: newId(), from: from,
        port: from && prefs.route !== "line" ? C.portAt(objById(from), start.w) : "" });
      return;
    }
    if (tool === "pen") {
      gesture = Object.assign(start, { type: "pen", id: newId(), abs: [r1(w.x), r1(w.y)] });
      draft[gesture.id] = C.penFrom(gesture.abs, { id: gesture.id, b: board || "-", c: prefs.pen, sw: prefs.sw, z: zTop() });
      render();
    }
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function dist(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)) || 1; }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  function zTop() { return board ? C.zTop(data, board) : 1; }

  // What moves with a selection: frames carry what lies inside them.
  function moveSet(ids) {
    var list = objs(), out = {};
    ids.forEach(function (id) {
      out[id] = 1;
      var o = objById(id);
      if (o && o.k === "frame") C.inFrame(list, o, measure).forEach(function (x) { out[x.id] = 1; });
    });
    // votes go with what they were cast for
    K.dotsOn(list, Object.keys(out), measure).forEach(function (id) { out[id] = 1; });
    return Object.keys(out);
  }

  function onMove(e) {
    if (!pts[e.pointerId]) return;
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var g = gesture;
    if (!g) return;
    if (g.type === "pinch") {
      var ids = Object.keys(pts);
      if (ids.length < 2) return;
      var a = pts[ids[0]], b = pts[ids[1]], m = mid(a, b), r = stageRect();
      var s = Math.max(0.1, Math.min(4, g.view.s * dist(a, b) / g.d));
      var wx = (g.mid.x - r.left - g.view.x) / g.view.s, wy = (g.mid.y - r.top - g.view.y) / g.view.s;
      view.s = s;
      view.x = m.x - r.left - wx * s;
      view.y = m.y - r.top - wy * s;
      viewChanged();
      return;
    }
    var dx = e.clientX - g.cx, dy = e.clientY - g.cy;
    if (!g.moved && Math.abs(dx) + Math.abs(dy) < (isTouch ? 8 : 4)) return;
    g.moved = true;
    var w = toWorld(e.clientX, e.clientY), wdx = w.x - g.w.x, wdy = w.y - g.w.y;
    if (g.type === "pan" || g.type === "vote") {
      view.x = g.view.x + dx; view.y = g.view.y + dy;
      viewChanged();
      return;
    }
    if (g.type === "move") {
      draft = {};
      g.ids.forEach(function (id) { var o = objById(id); if (o) draft[id] = C.moved(o, wdx, wdy); });
    } else if (g.type === "resize") {
      var o0 = g.orig, nw = o0.w + wdx, nh = o0.h + wdy;
      if (o0.k === "image" || (o0.k === "pen" && e.shiftKey)) { var k = Math.max(nw / o0.w, nh / o0.h); nw = o0.w * k; nh = o0.h * k; }
      if (o0.k === "text") nh = o0.h;
      draft = {};
      draft[g.id] = C.resized(o0, Math.max(o0.k === "text" ? 40 : 16, nw), Math.max(16, nh));
    } else if (g.type === "end") {
      var ar = clone(g.orig), tgt = objAtPoint(e.clientX, e.clientY, "");
      if (g.end === "a") { ar.ax = r1(w.x); ar.ay = r1(w.y); ar.ao = ""; } else { ar.bx = r1(w.x); ar.by = r1(w.y); ar.bo = ""; }
      g.target = tgt && tgt !== (g.end === "a" ? ar.bo : ar.ao) ? tgt : "";
      draft = {};
      draft[g.id] = ar;
    } else if (g.type === "create") {
      draft = {};
      draft[g.id] = shapeFrom(g, w);
      if (g.kind === "arrow") g.target = objAtPoint(e.clientX, e.clientY, g.from) || "";
    } else if (g.type === "pen") {
      var last = g.abs.length - 2;
      if (Math.abs(w.x - g.abs[last]) + Math.abs(w.y - g.abs[last + 1]) < 1.5 / view.s) return;
      if (g.abs.length >= C.MAX_PTS * 4) return;
      g.abs.push(r1(w.x), r1(w.y));
      draft[g.id] = C.penFrom(g.abs, draft[g.id]);
    } else if (g.type === "marquee") {
      g.rect = { x: Math.min(g.w.x, w.x), y: Math.min(g.w.y, w.y), w: Math.abs(wdx), h: Math.abs(wdy) };
      var hit = C.inRect(objs(), g.rect, measure);
      sel = g.base.concat(hit.filter(function (id) { return g.base.indexOf(id) < 0; }));
    }
    render();
  }

  function shapeFrom(g, w) {
    if (g.kind === "arrow") {
      return { id: g.id, b: board || "-", k: "arrow", ax: r1(g.w.x), ay: r1(g.w.y), bx: r1(w.x), by: r1(w.y),
        ao: g.from || "", bo: "", hd: "end", c: prefs.line, z: zTop(), rt: prefs.route, ap: g.port || "" };
    }
    var x = Math.min(g.w.x, w.x), y = Math.min(g.w.y, w.y), ww = Math.max(16, Math.abs(w.x - g.w.x)), hh = Math.max(16, Math.abs(w.y - g.w.y));
    if (g.kind === "frame") return { id: g.id, b: board || "-", k: "frame", x: r1(x), y: r1(y), w: r1(ww), h: r1(hh), tx: "", c: "gray", z: 0 };
    return { id: g.id, b: board || "-", k: "shape", shp: prefs.shape, f: "soft", c: prefs.line === "ink" ? "blue" : prefs.line,
      x: r1(x), y: r1(y), w: r1(ww), h: r1(hh), tx: "", z: zTop() };
  }

  function onUp(e) {
    if (!pts[e.pointerId]) return;
    delete pts[e.pointerId];
    var g = gesture;
    if (!g) return;
    if (g.type === "pinch") { if (!Object.keys(pts).length) gesture = null; return; }
    gesture = null;
    var w = toWorld(e.clientX, e.clientY), rows = {};
    if (g.type === "move") {
      if (g.moved) { Object.keys(draft).forEach(function (id) { rows[id] = draft[id]; }); draft = {}; commit(rows); }
      else {
        draft = {};
        var now = Date.now();
        if (lastTap.id === g.hit && now - lastTap.at < 400) { lastTap = { id: "", at: 0 }; startEdit(g.hit); }
        else lastTap = { id: g.hit, at: now };
      }
    } else if (g.type === "resize") {
      if (g.moved && draft[g.id]) { rows[g.id] = draft[g.id]; draft = {}; commit(rows); } else draft = {};
    } else if (g.type === "end") {
      var ar = draft[g.id];
      draft = {};
      if (g.moved && ar) {
        if (g.target) { if (g.end === "a") ar.ao = g.target; else ar.bo = g.target; }
        setPort(ar, g.end, g.target, w);
        rows[g.id] = keepEnds(ar);
        commit(rows);
      }
    } else if (g.type === "tap") {
      if (!g.moved) addAt(g.kind, w);
    } else if (g.type === "create") {
      var o = draft[g.id];
      draft = {};
      if (g.kind === "arrow") {
        if (!g.moved || !o) { toast(t("hint.arrow")); render(); return; }
        if (g.target) o.bo = g.target;
        setPort(o, "b", g.target, w);
        rows[g.id] = keepEnds(o);
        if (commit(rows)) { sel = [g.id]; setTool("select"); }
      } else {
        if (!g.moved) {
          o = shapeFrom(g, { x: g.w.x + (g.kind === "frame" ? 480 : 160), y: g.w.y + (g.kind === "frame" ? 320 : 110) });
          o.x -= o.w / 2; o.y -= o.h / 2;
        }
        rows[g.id] = o;
        if (commit(rows)) { sel = [g.id]; setTool("select"); if (g.kind === "shape" && !g.moved) startEdit(g.id); }
      }
    } else if (g.type === "pen") {
      var p = draft[g.id];
      delete draft[g.id];
      if (p) {
        var simple = C.simplify(g.abs, 0.6 / view.s);
        if (simple.length > C.MAX_PTS) simple = simple.slice(0, C.MAX_PTS);
        rows[g.id] = C.penFrom(simple, p);
        commit(rows);
      }
    } else if (g.type === "vote") {
      if (!g.moved) castVote(e.clientX, e.clientY);
    } else if (g.type === "marquee") {
      announce();
    } else if (g.type === "pan") {
      if (!g.moved && tool === "select") {
        if (sel.length) { sel = []; announce(); }
        var at = Date.now();            // a double tap on an empty spot: a sticky note there
        if (isTouch && lastTap.id === "@" && at - lastTap.at < 400) { lastTap = { id: "", at: 0 }; addAt("note", w); }
        else lastTap = { id: "@", at: at };
      }
    }
    render();
  }

  // The side an elbow or curved line leaves or reaches its object at:
  // where its end was let go, when that is near a side (else chosen by
  // itself). Straight lines keep aiming at the middle.
  function setPort(ar, end, target, w) {
    var key = end === "a" ? "ap" : "bp", o = target && objById(target);
    var side = o && ar.rt && ar.rt !== "line" ? C.portAt(o, w) : "";
    if (side) ar[key] = side; else delete ar[key];
  }

  // An arrow stuck to an object also keeps where it last pointed, so
  // it stays where it was if the object goes.
  function keepEnds(ar) {
    var m = C.index(objs().concat([ar]));
    var e = C.ends(ar, m);
    ar.ax = r1(e.a.x); ar.ay = r1(e.a.y); ar.bx = r1(e.b.x); ar.by = r1(e.b.y);
    if (ar.ao && ar.ao === ar.bo) ar.bo = "";
    return ar;
  }

  function cancelGesture() {
    if (gesture && gesture.type === "move" && gesture.moved) {
      var rows = {};
      Object.keys(draft).forEach(function (id) { rows[id] = draft[id]; });
      draft = {};
      commit(rows);
    }
    gesture = null;
    draft = {};
    render();
  }

  function addAt(kind, w) {
    var id = newId(), o;
    if (kind === "note") o = { id: id, b: board || "-", k: "note", x: r1(w.x - 100), y: r1(w.y - 100), w: 200, h: 200, tx: "", c: prefs.note, z: zTop() };
    else o = { id: id, b: board || "-", k: "text", x: r1(w.x), y: r1(w.y - 14), w: 280, h: 30, fs: 24, tx: "", c: prefs.line, z: zTop() };
    setTool("select");
    sel = [id];
    draft[id] = o;
    startEdit(id, true);
  }

  // ---------- 9. Text editor ----------
  function editable(o) { return o && (o.k === "note" || o.k === "text" || o.k === "shape" || o.k === "frame" || o.k === "arrow"); }
  function startEdit(id, fresh) {
    var o = cur(id);
    if (!editable(o)) return;
    endEdit();
    editing = { id: id, fresh: !!fresh, obj: clone(o) };
    var ed = $("editor");
    ed.value = o.tx || "";
    ed.placeholder = o.k === "frame" ? t("frame.name") : t("edit.ph");
    ed.maxLength = o.k === "frame" || o.k === "arrow" ? 120 : C.MAX_TEXT;
    ed.className = "ed-" + o.k;
    ed.hidden = false;
    placeEditor();
    ed.focus();
    ed.select();
    render();
  }
  function placeEditor() {
    var o = editing.obj, ed = $("editor"), s = view.s, st = ed.style, x, y, w, h, fs;
    if (o.k === "arrow") {
      var lp = C.labelAt(o, C.index(objs())), mx = lp.x, my = lp.y;
      w = 200; h = 34; fs = 14; x = mx - 100; y = my - 17;
    } else if (o.k === "frame") { x = o.x; y = o.y - 30; w = Math.max(160, o.w); h = 28; fs = 14; }
    else if (o.k === "text") { x = o.x; y = o.y; w = o.w; h = Math.max(o.fs * C.LH, C.textHeight(Object.assign({}, o, { tx: ed.value }), measure)) + 4; fs = o.fs; }
    else { x = o.x; y = o.y; w = o.w; h = o.h; fs = Math.min(24, Math.max(14, o.h / 8)); }
    st.left = (x * s + view.x) + "px";
    st.top = (y * s + view.y) + "px";
    st.width = Math.max(120, w * s) + "px";
    st.height = Math.max(28, h * s) + "px";
    st.fontSize = Math.max(11, fs * s) + "px";
    st.background = o.k === "note" ? C.COLORS[o.c][1] : "";
  }
  function endEdit(cancel) {
    if (!editing) return;
    var e = editing, ed = $("editor");
    editing = null;
    ed.hidden = true;
    delete draft[e.id];
    var o = clone(e.obj), was = objById(e.id);
    var text = ed.value.replace(/\r/g, "");
    if (o.k === "frame" || o.k === "arrow") text = text.replace(/\s+/g, " ").trim();
    if (!cancel) {
      if (o.k === "text" && !text.trim()) {
        if (was) { var del = {}; del[e.id] = null; commit(del); }
        sel = sel.filter(function (x) { return x !== e.id; });
      } else if (!was || text !== (was.tx || "")) {
        o.tx = text;
        if (o.k === "text") o.h = Math.round(C.textHeight(o, measure));
        var rows = {};
        rows[e.id] = o;
        commit(rows);
      }
    } else if (!was) sel = sel.filter(function (x) { return x !== e.id; });
    render();
    $("svg").focus({ preventScroll: true });
  }

  // ---------- 10. Toolbars ----------
  var TOOLS = ["select", "hand", "note", "text", "shape", "arrow", "pen", "frame"];
  function setTool(tl) {
    tool = tl;
    if (tl === "select" || tl === "hand" || tl === "pen") { prefs.tool = tl; savePrefs(); }
    if (tl !== "select") { sel = []; }
    $("svg").setAttribute("data-tool", tl);
    render();
  }
  function renderTools() {
    var bar = $("tools");
    if (!bar.childNodes.length) {
      TOOLS.forEach(function (tl) {
        var b = iconBtn("icon-btn", tl, t("tool." + tl), function () { if (voting) stopVote(); setTool(tl); });
        b.dataset.tool = tl;
        bar.appendChild(b);
      });
    }
    [].forEach.call(bar.children, function (b) { b.setAttribute("aria-pressed", b.dataset.tool === tool ? "true" : "false"); });
  }

  // The bar above the board: for the selection, or for the tool's
  // next object when nothing is selected.
  var popOpen = null;
  function closePop() { if (popOpen) { popOpen.remove(); popOpen = null; } }
  function pop(anchor, items) {
    closePop();
    var p = el("div", "pop");
    p.setAttribute("role", "menu");
    items.forEach(function (it) { p.appendChild(it); });
    document.body.appendChild(p);
    var r = anchor.getBoundingClientRect(), pw = p.offsetWidth;
    p.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + "px";
    p.style.top = (r.bottom + 6) + "px";
    popOpen = p;
    var first = p.querySelector("button");
    if (first) first.focus();
  }
  function swatch(c, fn) {
    var b = el("button", "sw");
    b.type = "button";
    b.style.background = C.COLORS[c][0];
    b.setAttribute("aria-label", t("c." + c));
    b.title = t("c." + c);
    b.setAttribute("role", "menuitem");
    b.addEventListener("click", function () { closePop(); fn(c); });
    return b;
  }
  function choice(icon, lbl, fn) {
    var b = iconBtn("icon-btn", icon, lbl, function () { closePop(); fn(); });
    b.setAttribute("role", "menuitem");
    return b;
  }
  // Applies f(copy) to every selected object of the kinds given.
  function each(kinds, f) {
    var rows = {};
    sel.forEach(function (id) {
      var o = objById(id);
      if (!o || (kinds && kinds.indexOf(o.k) < 0)) return;
      var c = clone(o);
      if (f(c) !== false) rows[id] = c;
    });
    commit(rows);
  }
  var WIDTHS = [[2, "w.thin"], [3, "w.mid"], [6, "w.thick"], [12, "w.marker"]];

  function renderCtx() {
    var bar = $("ctx");
    if ((gesture && gesture.moved) || voting) { bar.hidden = true; return; }
    bar.textContent = "";
    var list = sel.map(objById).filter(Boolean);
    var kinds = {};
    list.forEach(function (o) { kinds[o.k] = 1; });
    var add = function (b) { bar.appendChild(b); return b; };
    var colorOf = list.length ? list[0].c : tool === "note" ? prefs.note : tool === "pen" ? prefs.pen : prefs.line;
    function colorBtn(apply) {
      var b = el("button", "icon-btn sw-btn");
      b.type = "button";
      b.setAttribute("aria-label", t("ctx.color"));
      b.title = t("ctx.color");
      b.setAttribute("aria-haspopup", "menu");
      var dot = el("span", "dot");
      dot.style.background = C.COLORS[colorOf] ? C.COLORS[colorOf][0] : C.COLORS.ink[0];
      b.appendChild(dot);
      b.addEventListener("click", function () { pop(b, C.COLOR_KEYS.map(function (c) { return swatch(c, apply); })); });
      return add(b);
    }
    if (!list.length) {
      if (tool === "note") colorBtn(function (c) { prefs.note = c; savePrefs(); render(); });
      else if (tool === "pen") {
        colorBtn(function (c) { prefs.pen = c; savePrefs(); render(); });
        widthBtn(function (w) { prefs.sw = w; savePrefs(); });
      } else if (tool === "shape") {
        shapeBtn(prefs.shape, function (s) { prefs.shape = s; savePrefs(); render(); });
        colorBtn(function (c) { prefs.line = c; savePrefs(); render(); });
      } else if (tool === "arrow") {
        routeBtn(prefs.route, function (r) { prefs.route = r; savePrefs(); render(); });
        colorBtn(function (c) { prefs.line = c; savePrefs(); render(); });
      } else if (tool === "text") colorBtn(function (c) { prefs.line = c; savePrefs(); render(); });
      bar.hidden = !bar.childNodes.length;
      return;
    }
    if (!kinds.image || Object.keys(kinds).length > 1) {
      colorBtn(function (c) {
        each(null, function (o) { if (o.k === "image") return false; o.c = c; });
        if (kinds.note) prefs.note = c;
        if (kinds.pen) prefs.pen = c;
        if (kinds.text || kinds.arrow) prefs.line = c;
        savePrefs();
      });
    }
    if (kinds.shape) {
      var s0 = list.filter(function (o) { return o.k === "shape"; })[0];
      shapeBtn(s0.shp, function (s) { prefs.shape = s; savePrefs(); each(["shape"], function (o) { o.shp = s; delete o.sym; }); }, true);
      var fb = add(iconBtn("icon-btn", "f_" + s0.f, t("ctx.fill"), function () {
        pop(fb, C.FILLS.map(function (f) { return choice("f_" + f, t("f." + f), function () { each(["shape"], function (o) { o.f = f; }); }); }));
      }));
      fb.setAttribute("aria-haspopup", "menu");
    }
    if (kinds.arrow) {
      var a0 = list.filter(function (o) { return o.k === "arrow"; })[0];
      routeBtn(a0.rt || "line", function (r) {
        prefs.route = r; savePrefs();
        each(["arrow"], function (o) { if (r === "line") { delete o.rt; delete o.ap; delete o.bp; } else o.rt = r; });
      });
      var h0 = C.headsOf(a0);
      ["a", "b"].forEach(function (end) {
        var hb = add(iconBtn("icon-btn" + (end === "a" ? " flip" : ""), "hs_" + h0[end], t(end === "a" ? "ctx.headA" : "ctx.headB"), function () {
          pop(hb, C.HEAD_STYLES.map(function (h) {
            var c = choice("hs_" + h, t("hs." + h), function () {
              each(["arrow"], function (o) {
                var hz = C.headsOf(o);
                hz[end] = h;
                o.ha = hz.a; o.hb = hz.b; o.hd = C.hdFor(hz.a, hz.b);
              });
            });
            if (end === "a") c.classList.add("flip");
            return c;
          }));
        }));
        hb.setAttribute("aria-haspopup", "menu");
      });
      var db = add(iconBtn("icon-btn", "dash", t("ctx.dash"), function () {
        var on = !a0.ds;
        each(["arrow"], function (o) { o.ds = on; });
      }));
      db.setAttribute("aria-pressed", a0.ds ? "true" : "false");
    }
    if (kinds.pen) widthBtn(function (w) { prefs.sw = w; savePrefs(); each(["pen"], function (o) { o.sw = w; }); });
    if (kinds.text) {
      add(iconBtn("icon-btn", "small", t("ctx.smaller"), function () { textSize(-1); }));
      add(iconBtn("icon-btn", "big", t("ctx.bigger"), function () { textSize(1); }));
    }
    var placeable = list.filter(function (o) { return o.k !== "arrow"; });
    if (placeable.length >= 2) {
      if (placeable.some(function (o) { return o.k === "note" || o.k === "text" || o.k === "shape"; })) {
        var lb = add(iconBtn("icon-btn", "lay", t("ctx.lay"), function () { pop(lb, layItems(sel.slice())); }));
        lb.setAttribute("aria-haspopup", "menu");
      }
      var ab = add(iconBtn("icon-btn", "align", t("ctx.align"), function () {
        var items = C.ALIGN_EDGES.map(function (e) { return choice("al_" + e, t("al." + e), function () { placeAll(C.align(objs(), sel, e, "")); }); });
        if (placeable.length >= 3) C.SPREAD_DIRS.forEach(function (d) { items.push(choice("sp_" + d, t("sp." + d), function () { placeAll(C.align(objs(), sel, "", d)); })); });
        pop(ab, items);
      }));
      ab.setAttribute("aria-haspopup", "menu");
    }
    if (list.length === 1 && editable(list[0])) add(iconBtn("icon-btn", "edit", t("ctx.edit"), function () { startEdit(list[0].id); }));
    add(el("span", "sep"));
    add(iconBtn("icon-btn", "front", t("ctx.front"), function () { var z = C.zTop(data, board); each(null, function (o) { o.z = z++; }); }));
    add(iconBtn("icon-btn", "back", t("ctx.back"), function () { var z = C.zBottom(data, board) - sel.length; each(null, function (o) { o.z = z++; }); }));
    add(iconBtn("icon-btn", "dup", t("ctx.dup"), duplicate));
    if (list.length === 1 && list[0].k === "frame") {
      add(iconBtn("icon-btn", "exp", t("ctx.exportFrame"), function () { openExport("frame"); }));
      if (atelierInstalled()) add(iconBtn("icon-btn", "atelier", t("ctx.atelier"), function () { frameToAtelier(list[0]); }));
    }
    if (sendApi() && K.items(list).length) add(iconBtn("icon-btn", "send", t("ctx.send"), function () { sendItems(K.items(list)); }));
    add(iconBtn("icon-btn del", "trash", t("ctx.del"), removeSel));
    bar.hidden = false;
  }
  // Auto layout and alignment (DG3): one undo step; ids null = the
  // whole board.
  function layItems(ids) {
    return ["tree.v", "tree.h", "flow.v", "flow.h"].map(function (k) {
      var b = textBtn("pop-txt", t("lay." + k), function () {
        closePop();
        var p = k.split(".");
        placeAll(C.layout(objs(), ids, { kind: p[0], dir: p[1] }));
      });
      b.setAttribute("role", "menuitem");
      return b;
    });
  }
  function placeAll(rows) {
    if (!Object.keys(rows).length) { toast(t("lay.same")); return; }
    commit(rows);
  }
  function routeBtn(cur0, fn) {
    var b = iconBtn("icon-btn", "r_" + cur0, t("ctx.route"), function () {
      pop(b, C.ROUTES.map(function (r) { return choice("r_" + r, t("rt." + r), function () { fn(r); }); }));
    });
    b.setAttribute("aria-haspopup", "menu");
    $("ctx").appendChild(b);
  }
  function shapeBtn(cur0, fn, change) {
    var b = iconBtn("icon-btn", "s_" + cur0, t("ctx.shape"), function () {
      var items = C.SHAPES.map(function (s) { return choice("s_" + s, t("shp." + s), function () { fn(s); }); });
      items.push(choice("lib", t("ctx.lib"), function () { openLibrary(change); }));
      pop(b, items);
    });
    b.setAttribute("aria-haspopup", "menu");
    $("ctx").appendChild(b);
  }
  function widthBtn(fn) {
    var b = iconBtn("icon-btn", "width", t("ctx.width"), function () {
      pop(b, WIDTHS.map(function (w) {
        var c = textBtn("pop-txt", t(w[1]), function () { closePop(); fn(w[0]); });
        c.setAttribute("role", "menuitem");
        return c;
      }));
    });
    b.setAttribute("aria-haspopup", "menu");
    $("ctx").appendChild(b);
  }
  var SIZES = [12, 16, 20, 24, 32, 40, 56, 72, 96, 128];
  function textSize(dir) {
    each(["text"], function (o) {
      var i = 0;
      while (i < SIZES.length - 1 && SIZES[i] < o.fs) i++;
      if (dir < 0 && SIZES[i] >= o.fs) i = Math.max(0, i - 1);
      else if (dir > 0 && SIZES[i] <= o.fs) i = Math.min(SIZES.length - 1, i + 1);
      o.fs = SIZES[i];
      o.h = Math.round(C.textHeight(o, measure));
    });
  }

  function updateButtons() {
    var h = H();
    $("undo-btn").disabled = !h.u.length;
    $("redo-btn").disabled = !h.r.length;
  }

  // ---------- 11. Edits on the selection ----------
  function removeSel() {
    if (!sel.length) return;
    var rows = {}, n = 0;
    sel.forEach(function (id) { if (objById(id)) { rows[id] = null; n++; } });
    // arrows stuck to a removed object stay where they were drawn
    objs().forEach(function (o) {
      if (o.k !== "arrow" || Object.prototype.hasOwnProperty.call(rows, o.id)) return;
      if (rows[o.ao] === null || rows[o.bo] === null) {
        var c = keepEnds(clone(o));
        if (rows[o.ao] === null) c.ao = "";
        if (rows[o.bo] === null) c.bo = "";
        rows[o.id] = c;
      }
    });
    if (!n) return;
    sel = [];
    if (commit(rows)) {
      var h = H(), step = h.u[h.u.length - 1];
      toast(t("toast.deleted"), function () { if (H() === h && h.u[h.u.length - 1] === step) undo(); });
    }
    announce();
  }
  function duplicate() {
    var list = sel.map(objById).filter(Boolean);
    if (!list.length) return;
    paste(list, 24);
  }
  function paste(list, off) {
    var cp = C.copies(list, newId, off, off, zTop()), rows = {};
    cp.forEach(function (o) { rows[o.id] = o; });
    if (commit(rows)) { sel = cp.map(function (o) { return o.id; }); announce(); render(); }
  }
  function nudge(dx, dy) {
    var ids = moveSet(sel), rows = {};
    ids.forEach(function (id) { var o = objById(id); if (o) rows[id] = C.moved(o, dx, dy); });
    commit(rows);
  }

  function announce() {
    if (!sel.length) { say(t("live.none")); return; }
    if (sel.length > 1) { say(t("live.selN", { n: sel.length })); return; }
    var o = objById(sel[0]);
    if (o) say(t("live.sel", { kind: kindName(o), text: C.words(o).slice(0, 120) }));
  }

  // ---------- 12. Pictures ----------
  function dialogHost() {
    try { return window.orosDialog || (window.parent && window.parent.orosDialog) || null; }
    catch (e) { return window.orosDialog || null; }
  }
  function localPickFile(accept) {
    return new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file";
      inp.accept = accept;
      inp.hidden = true;
      inp.addEventListener("change", function () { var f = inp.files && inp.files[0]; inp.remove(); resolve(f || null); });
      inp.addEventListener("cancel", function () { inp.remove(); resolve(null); });
      document.body.appendChild(inp);
      inp.click();
    });
  }
  var PIC_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif";
  // Down to at most 1024 px and the size limit, as JPEG on white.
  function encodePicture(blob) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob), im = new Image();
      im.onload = function () {
        URL.revokeObjectURL(url);
        var out = null;
        try {
          var side = Math.min(1024, Math.max(im.naturalWidth, im.naturalHeight));
          for (var round = 0; round < 6 && !out; round++) {
            var k = side / Math.max(im.naturalWidth, im.naturalHeight);
            var cv = document.createElement("canvas");
            cv.width = Math.max(1, Math.round(im.naturalWidth * k));
            cv.height = Math.max(1, Math.round(im.naturalHeight * k));
            var g = cv.getContext("2d");
            g.fillStyle = "#ffffff";
            g.fillRect(0, 0, cv.width, cv.height);
            g.drawImage(im, 0, 0, cv.width, cv.height);
            [0.85, 0.7, 0.55].forEach(function (q) {
              if (out) return;
              var src = cv.toDataURL("image/jpeg", q);
              if (src.length <= C.IMG_LEN) out = { src: src, w: cv.width, h: cv.height };
            });
            side = Math.round(side * 0.75);
          }
        } catch (e) { out = null; }
        resolve(out);
      };
      im.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      im.src = url;
    });
  }
  function picBytes() {
    var n = 0;
    data.objs.forEach(function (o) { if (o.k === "image") n += o.src.length; });
    return n;
  }
  function addPictures(files, at) {
    var list = [].slice.call(files || []).filter(function (f) { return f && /^image\//.test(f.type || "image/"); });
    if (!list.length) return;
    var w = at || toWorld(stageRect().left + stageRect().width / 2, stageRect().top + stageRect().height / 2);
    var rows = {}, z = zTop(), off = 0;
    var next = function (i) {
      if (i >= list.length) {
        if (Object.keys(rows).length && commit(rows)) { sel = Object.keys(rows); setTool("select"); }
        return;
      }
      var f = list[i];
      if (f.size > 30 * 1024 * 1024) { toast(t("toast.picBad")); next(i + 1); return; }
      encodePicture(f).then(function (r) {
        if (!r) { toast(t("toast.picBad")); next(i + 1); return; }
        var used = picBytes();
        Object.keys(rows).forEach(function (id) { used += rows[id].src.length; });
        if (used + r.src.length > IMG_TOTAL) { toast(t("toast.picBudget")); next(list.length); return; }
        var k = Math.min(1, 400 / Math.max(r.w, r.h)), id = newId();
        rows[id] = { id: id, b: board || "-", k: "image", src: r.src, w: Math.round(r.w * k), h: Math.round(r.h * k),
          x: r1(w.x - r.w * k / 2 + off), y: r1(w.y - r.h * k / 2 + off), z: z++ };
        off += 24;
        next(i + 1);
      });
    };
    next(0);
  }
  function pickPicture() {
    var dlg = dialogHost();
    var pick = dlg && typeof dlg.openFile === "function" ? dlg.openFile(PIC_ACCEPT) : localPickFile(PIC_ACCEPT);
    Promise.resolve(pick).then(function (f) { if (f) addPictures([f]); }, function () { toast(t("toast.picBad")); });
  }

  // ---------- 13. Dialogs: boards, export ----------
  function makeDialog(id, title) {
    var stale = $(id);
    if (stale) stale.remove();
    var dlg = document.createElement("dialog");
    dlg.id = id;
    dlg.className = "wb-dlg";
    var h = el("div", "dlg-title", title);
    h.id = id + "-t";
    dlg.setAttribute("aria-labelledby", h.id);
    dlg.appendChild(h);
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () { setTimeout(function () { dlg.remove(); }, 0); });
    return dlg;
  }
  function showDialog(dlg) {
    closePop();
    endEdit();
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function openBoards() {
    var dlg = makeDialog("wb-boards", t("boards.title"));
    var ul = el("ul", "board-list");
    var list = C.boards(data).slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || "") || (a.id < b.id ? -1 : 1); });
    if (!list.length) ul.appendChild(el("li", "dlg-sub", t("boards.none")));
    list.forEach(function (b) {
      var li = el("li", b.id === board ? "on" : "");
      var name = b.name || t("board.untitled");
      var open = textBtn("board-open", "", function () { dlg.close(); openBoard(b.id); });
      open.appendChild(el("span", "bn", name));
      open.appendChild(el("span", "bc", t("boards.count", { n: C.objsOf(data, b.id).length })));
      if (b.id === board) open.setAttribute("aria-current", "true");
      li.appendChild(open);
      li.appendChild(iconBtn("icon-btn", "rename", t("boards.rename"), function () { dlg.close(); nameBoard(b); }));
      li.appendChild(iconBtn("icon-btn del", "trash", t("boards.delete"), function () { dlg.close(); askDelete(b); }));
      ul.appendChild(li);
    });
    dlg.appendChild(ul);
    var acts = el("div", "dlg-actions");
    acts.appendChild(textBtn("dlg-btn primary", t("board.new"), function () { dlg.close(); nameBoard(null); }));
    acts.appendChild(textBtn("dlg-btn", t("close"), function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }
  function nameBoard(b) {
    var dlg = makeDialog("wb-name", b ? t("boards.rename") : t("board.new"));
    var form = el("form");
    var lbl = el("label", "fld-lbl", t("boards.name"));
    var inp = el("input");
    inp.type = "text";
    inp.maxLength = 120;
    inp.id = "wb-name-in";
    lbl.htmlFor = inp.id;
    inp.value = b ? b.name : "";
    inp.placeholder = t("board.untitled");
    form.appendChild(lbl);
    form.appendChild(inp);
    var acts = el("div", "dlg-actions");
    var ok = textBtn("dlg-btn primary", b ? t("boards.save") : t("boards.create"));
    ok.type = "submit";
    acts.appendChild(ok);
    acts.appendChild(textBtn("dlg-btn", t("cancel"), function () { dlg.close(); }));
    form.appendChild(acts);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = inp.value.replace(/\s+/g, " ").trim();
      dlg.close();
      if (b) { if (name !== b.name) save(C.putBoard(data, b.id, name, Date.now())); return; }
      var id = newId();
      if (save(C.putBoard(data, id, name || t("board.new"), Date.now()))) { openBoard(id); setTimeout(fit, 0); }
    });
    dlg.appendChild(form);
    showDialog(dlg);
    inp.focus();
    inp.select();
  }
  function askDelete(b) {
    var dlg = makeDialog("wb-del", t("boards.delete"));
    dlg.appendChild(el("p", "dlg-sub", t("boards.delAsk", { name: b.name || t("board.untitled") })));
    var acts = el("div", "dlg-actions");
    acts.appendChild(textBtn("dlg-btn danger", t("boards.delete"), function () {
      dlg.close();
      if (save(C.removeBoard(data, b.id, Date.now()))) {
        delete hist[b.id];
        delete prefs.views[b.id];
        if (b.id === board) openBoard(firstBoard());
        toast(t("boards.deleted"));
      }
    }));
    acts.appendChild(textBtn("dlg-btn", t("cancel"), function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  var FMT = {
    png: { ext: ".png", mime: "image/png", desc: "PNG" },
    svg: { ext: ".svg", mime: "image/svg+xml", desc: "SVG" },
    pdf: { ext: ".pdf", mime: "application/pdf", desc: "PDF" },
    drawio: { ext: ".drawio", mime: "application/vnd.jgraph.mxfile", desc: "draw.io" }
  };
  function makeAccept(f) { var a = {}; a[f.mime] = [f.ext]; return a; }   // R37: no computed keys
  function fileBase(name) {
    var s = String(name || "whiteboard").replace(/[\\\/:*?\x22<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim();
    return (s || "whiteboard").slice(0, 60);
  }

  // what: "all" | "sel" | "frame"
  function exportList(what) {
    var list = objs();
    if (what === "frame" && sel.length === 1) {
      var f = objById(sel[0]);
      if (f && f.k === "frame") return C.inFrame(list, f, measure);
    }
    if (what === "sel" && sel.length) {
      var keep = {};
      moveSet(sel).forEach(function (id) { keep[id] = 1; });
      return list.filter(function (o) { return keep[o.id]; });
    }
    return list;
  }
  function exportSvg(list, bg, title) {
    var r = C.bounds(list, measure, 32);
    if (!r) return null;
    return { svg: C.toSvg(C.scene(list, { measure: measure, frameName: t("frame.name") }), r, { title: title, bg: bg ? C.PAPER : "none" }), w: r.w, h: r.h };
  }
  function toPng(r, bg) {
    var scale = Math.min(2, 8192 / r.w, 8192 / r.h, Math.sqrt(40000000 / (r.w * r.h)));
    if (scale < 0.25) { toast(t("toast.big")); return Promise.resolve(null); }
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml;charset=utf-8" }));
      var im = new Image();
      im.onload = function () {
        try {
          var cv = document.createElement("canvas");
          cv.width = Math.round(r.w * scale);
          cv.height = Math.round(r.h * scale);
          var g = cv.getContext("2d");
          if (bg) { g.fillStyle = C.PAPER; g.fillRect(0, 0, cv.width, cv.height); }
          g.drawImage(im, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url);
          cv.toBlob(function (b) { if (!b) toast(t("toast.big")); resolve(b ? { blob: b, w: cv.width, h: cv.height } : null); }, "image/png");
        } catch (e) { URL.revokeObjectURL(url); toast(t("toast.big")); resolve(null); }
      };
      im.onerror = function () { URL.revokeObjectURL(url); toast(t("toast.big")); resolve(null); };
      im.src = url;
    });
  }
  var pdfLib = null;
  function loadPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (pdfLib) return pdfLib;
    pdfLib = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "../vendor/jspdf.umd.min.js";
      s.onload = function () { if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF); else reject(new Error("jspdf")); };
      s.onerror = function () { pdfLib = null; reject(new Error("jspdf")); };
      document.head.appendChild(s);
    });
    return pdfLib;
  }
  // A PDF page the size of the board (one CSS px = 0.75 pt), with the
  // board drawn as a picture at twice the screen size.
  function toPdf(r, title) {
    return Promise.all([loadPdf(), toPng(r, true)]).then(function (res) {
      var JsPDF = res[0], png = res[1];
      if (!png) return null;
      var k = Math.min(0.75, 14000 / r.w, 14000 / r.h), pw = r.w * k, ph = r.h * k;
      var doc = new JsPDF({ orientation: pw > ph ? "landscape" : "portrait", unit: "pt", format: [pw, ph], compress: true });
      doc.setProperties({ title: title, creator: "orOS Whiteboard" });
      return png.blob.arrayBuffer().then(function (ab) {
        doc.addImage(new Uint8Array(ab), "PNG", 0, 0, pw, ph, undefined, "FAST");
        return doc.output("blob");
      });
    }).catch(function (e) { console.error("[orOS] whiteboard: PDF failed", e); toast(t("toast.pdfFail")); return null; });
  }
  function buildExport(fmt, what, bg) {
    var b = C.board(data, board), title = b ? b.name || t("board.untitled") : t("app.name");
    var list = exportList(what);
    if (what === "frame" && list[0] && list[0].k === "frame" && list[0].tx) title = list[0].tx;
    if (fmt === "drawio") {
      if (!list.length) { toast(t("exp.empty")); return Promise.resolve(null); }
      return loadScript("diagram.js").then(function () {
        return { blob: new Blob([window.WhiteboardDiagram.writeDrawio(list, title)], { type: FMT.drawio.mime }), name: fileBase(title) + FMT.drawio.ext };
      });
    }
    var r = exportSvg(list, fmt === "pdf" ? true : bg, title);
    if (!r) { toast(t("exp.empty")); return Promise.resolve(null); }
    var name = fileBase(title) + FMT[fmt].ext;
    if (fmt === "svg") return Promise.resolve({ blob: new Blob([r.svg], { type: FMT.svg.mime }), name: name });
    if (fmt === "pdf") return toPdf(r, title).then(function (bl) { return bl ? { blob: bl, name: name } : null; });
    return toPng(r, bg).then(function (x) { return x ? { blob: x.blob, name: name } : null; });
  }
  function downloadBlob(blob, fileName, f) {
    var dlg = dialogHost();
    if (dlg && typeof dlg.saveFile === "function") {
      dlg.saveFile({ blob: blob, filename: fileName, mime: f.mime, types: [{ description: f.desc, accept: makeAccept(f) }] })
        .then(function (r) { if (r && r.ok) toast(t("toast.exported")); });
      return;                         // cancel (ok=false) = silent exit
    }
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
    toast(t("toast.exported"));
  }
  function saveToFiles(blob, name) {
    var fs = null;
    try { fs = window.parent && window.parent !== window ? window.parent.orosFS : null; } catch (e) { fs = null; }
    if (!fs || typeof fs.writeBlob !== "function") { toast(t("toast.noFiles")); return; }
    var dir = "/internal/Whiteboard";
    Promise.resolve(typeof fs.mkdir === "function" ? fs.mkdir(dir).catch(function () {}) : null)
      .then(function () { return fs.writeBlob(dir + "/" + name, blob); })
      .then(function () { toast(t("toast.saved")); }, function () { toast(t("toast.noFiles")); });
  }
  function openExport(what0) {
    if (!objs().length) { toast(t("exp.empty")); return; }
    var oneFrame = sel.length === 1 && objById(sel[0]) && objById(sel[0]).k === "frame";
    var what = what0 || (oneFrame ? "frame" : sel.length ? "sel" : "all");
    if (!FMT[prefs.fmt]) prefs.fmt = "png";
    var dlg = makeDialog("wb-export", t("exp.title"));
    function seg(lbl, opts, val, set) {
      var fs = el("fieldset", "seg-field");
      fs.appendChild(el("legend", "fld-lbl", lbl));
      var s = el("div", "seg");
      opts.forEach(function (op) {
        var b = textBtn("", op[1], function () {
          set(op[0]);
          [].forEach.call(s.children, function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          sync();
        });
        b.setAttribute("aria-pressed", op[0] === val ? "true" : "false");
        s.appendChild(b);
      });
      fs.appendChild(s);
      return fs;
    }
    dlg.appendChild(seg(t("exp.format"), [["png", "PNG"], ["svg", "SVG"], ["pdf", "PDF"], ["drawio", "draw.io"]], prefs.fmt, function (v) { prefs.fmt = v; savePrefs(); }));
    var whats = [["all", t("exp.all")]];
    if (sel.length) whats.push(oneFrame ? ["frame", t("exp.frame")] : ["sel", t("exp.sel")]);
    if (whats.length > 1) dlg.appendChild(seg(t("exp.what"), whats, what, function (v) { what = v; }));
    else what = "all";
    var bgF = seg(t("exp.bg"), [["paper", t("exp.paper")], ["clear", t("exp.clear")]], prefs.bg, function (v) { prefs.bg = v; savePrefs(); });
    dlg.appendChild(bgF);
    function sync() { bgF.hidden = prefs.fmt === "pdf" || prefs.fmt === "drawio"; }
    sync();
    var acts = el("div", "dlg-actions wrap");
    acts.appendChild(textBtn("dlg-btn primary", t("exp.save"), function () {
      var f = FMT[prefs.fmt];
      dlg.close();
      buildExport(prefs.fmt, what, prefs.bg !== "clear").then(function (x) { if (x) downloadBlob(x.blob, x.name, f); });
    }));
    acts.appendChild(textBtn("dlg-btn", t("exp.files"), function () {
      dlg.close();
      buildExport(prefs.fmt, what, prefs.bg !== "clear").then(function (x) { if (x) saveToFiles(x.blob, x.name); });
    }));
    acts.appendChild(textBtn("dlg-btn", t("close"), function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ---------- 13b. Wave D2: voting, timer, templates, Mind map, other apps ----------
  function shell() {
    try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; }
  }
  function fsApi() {
    try { return (window.parent && window.parent.orosFS) || window.orosFS || null; } catch (e) { return window.orosFS || null; }
  }
  function sendApi() {
    var p = shell();
    try { return p && p.orosSend && typeof p.orosSend.open === "function" ? p.orosSend : null; } catch (e) { return null; }
  }
  function installed(id) {
    var p = shell();
    try {
      if (!p || typeof p.__orosOpenAt !== "function") return false;
      if (typeof p.orosAssistInstalled !== "function") return true;
      return p.orosAssistInstalled().some(function (a) { return a && a.id === id; });
    } catch (e) { return false; }
  }
  function atelierInstalled() { return installed("atelier"); }
  // A script of orOS loaded on first use, with this file's ?v=.
  var loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = src + (SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "");
      sc.onload = function () { resolve(); };
      sc.onerror = function () { delete loaded[src]; reject(new Error("load " + src)); };
      document.head.appendChild(sc);
    });
    return loaded[src];
  }
  function boardTitle() { var b = board && C.board(data, board); return b ? b.name || t("board.untitled") : t("app.name"); }
  function pickBtn(name, sub, n, fn) {
    var b = textBtn("pick-btn", "", fn);
    if (n !== null && n !== undefined) b.appendChild(el("span", "pk-n", String(n)));
    var tx = el("span", "pk-txt");
    tx.appendChild(el("span", "pk-name", name));
    if (sub) tx.appendChild(el("span", "pk-sub", sub));
    b.appendChild(tx);
    return b;
  }
  // Shows the given objects (after a template or an import).
  function showList(list) {
    var r = stageRect(), b = C.bounds(list, measure, 40);
    if (!b) return;
    var s = Math.max(0.1, Math.min(1, (r.width - 80) / b.w, (r.height - 120) / b.h));
    view.s = s;
    view.x = r.width / 2 - (b.x + b.w / 2) * s;
    view.y = r.height / 2 - (b.y + b.h / 2) * s;
    viewChanged();
  }
  // New objects in one undo step: in the middle of the screen on an
  // empty board, else to the right of what is there (never on top).
  function insertObjs(list, msg) {
    if (!list.length) return;
    var r = stageRect(), c = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    var have = C.bounds(objs(), measure, 0), size = C.bounds(list, measure, 0);
    if (have && size) c = { x: have.x + have.w + 200 + size.w / 2, y: have.y + size.h / 2 };
    var placed = K.place(list, Math.round(c.x), Math.round(c.y), zTop(), board || "-"), rows = {};
    placed.forEach(function (o) { rows[o.id] = o; });
    if (voting) stopVote();
    setTool("select");
    if (!commit(rows)) return;
    sel = placed.map(function (o) { return o.id; });
    showList(placed);
    var h = H(), step = h.u[h.u.length - 1];
    toast(msg, function () { if (H() === h && h.u[h.u.length - 1] === step) undo(); });
    announce();
    render();
  }

  function openMore() {
    var items = [];
    function item(lbl, fn) {
      var b = textBtn("pop-txt", lbl, function () { closePop(); fn(); });
      b.setAttribute("role", "menuitem");
      items.push(b);
    }
    item(t("m.tpl"), openTemplates);
    item(t("m.vote"), openVote);
    if (objs().some(K.isDot)) item(t("m.results"), openResults);
    item(t("m.timer"), openTimer);
    item(t("m.mind"), openMindmap);
    item(t("m.lib"), function () { openLibrary(false); });
    item(t("m.lay"), function () { pop($("more-btn"), layItems(null)); });
    item(t("m.drawio"), openDrawio);
    item(t("m.mermaid"), openMermaid);
    if (sendApi()) item(t("m.send"), function () { sendItems(K.items(objs())); });
    pop($("more-btn"), items);
  }

  // ---- Dot voting ----
  // voting = { per, n (person), c (their colour), mine: [dot ids] }.
  // Screen state only: the dots themselves are ordinary objects.
  var voting = null;
  var VOTE_COLORS = ["red", "blue", "green", "purple", "orange", "pink", "teal", "ink"];
  function openVote() {
    var dlg = makeDialog("wb-vote", t("vote.title"));
    dlg.appendChild(el("p", "dlg-sub", t("vote.how")));
    var form = el("form");
    var lbl = el("label", "fld-lbl", t("vote.per"));
    var inp = el("input");
    inp.type = "number"; inp.min = "1"; inp.max = String(K.MAX_VOTES); inp.step = "1";
    inp.id = "wb-vote-per"; lbl.htmlFor = inp.id;
    inp.value = String(prefs.votes);
    form.appendChild(lbl);
    form.appendChild(inp);
    var acts = el("div", "dlg-actions wrap");
    var ok = textBtn("dlg-btn primary", t("vote.start"));
    ok.type = "submit";
    acts.appendChild(ok);
    if (objs().some(K.isDot)) acts.appendChild(textBtn("dlg-btn", t("vote.results"), function () { dlg.close(); openResults(); }));
    acts.appendChild(textBtn("dlg-btn", t("cancel"), function () { dlg.close(); }));
    form.appendChild(acts);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var n = Math.max(1, Math.min(K.MAX_VOTES, Math.round(+inp.value) || prefs.votes));
      prefs.votes = n;
      savePrefs();
      dlg.close();
      startVote(n);
    });
    dlg.appendChild(form);
    showDialog(dlg);
    inp.focus();
  }
  function startVote(per) {
    setTool("select");
    sel = [];
    voting = { per: per, n: 1, c: VOTE_COLORS[0], mine: [] };
    say(t("vote.person", { n: 1 }) + ". " + t("vote.left", { n: per, per: per }));
    render();
  }
  function stopVote() { voting = null; render(); }
  function nextPerson() {
    if (!voting) return;
    voting.n++;
    voting.c = VOTE_COLORS[(voting.n - 1) % VOTE_COLORS.length];
    voting.mine = [];
    say(t("vote.person", { n: voting.n }) + ". " + t("vote.left", { n: voting.per, per: voting.per }));
    render();
  }
  function votesLeft() {
    voting.mine = voting.mine.filter(function (id) { return !!objById(id); });
    return voting.per - voting.mine.length;
  }
  function castVote(cx, cy) {
    var hits = document.elementsFromPoint ? document.elementsFromPoint(cx, cy) : [document.elementFromPoint(cx, cy)];
    var target = null, rows = {};
    for (var i = 0; i < hits.length && !target; i++) {
      var o = objById(hitId(hits[i]));
      if (!o) continue;
      if (K.isDot(o)) {
        if (voting.mine.indexOf(o.id) >= 0) {           // your own dot: take it back
          rows[o.id] = null;
          if (commit(rows)) say(t("vote.left", { n: votesLeft(), per: voting.per }));
          render();
          return;
        }
        continue;                                       // someone else's: look under it
      }
      if (K.votable(o)) target = o;
    }
    if (!target) { toast(t("vote.miss")); return; }
    if (votesLeft() <= 0) { toast(t("vote.none")); return; }
    var dot = K.dotFor(target, objs(), { id: newId(), c: voting.c, z: zTop() }, measure);
    if (!dot) { toast(t("vote.none")); return; }
    rows[dot.id] = dot;
    if (commit(rows)) {
      voting.mine.push(dot.id);
      say(t("vote.left", { n: votesLeft(), per: voting.per }));
    }
    render();
  }
  function paintVote() {
    var bar = $("vote-bar");
    if (!voting) { bar.hidden = true; bar.textContent = ""; bar.dataset.key = ""; return; }
    var left = votesLeft(), key = [voting.n, voting.c, left, LANG].join("|");
    bar.hidden = false;
    if (bar.dataset.key === key) return;
    bar.dataset.key = key;
    bar.textContent = "";
    var info = el("span", "vote-left");
    var d = el("span", "vote-dot");
    d.style.background = C.COLORS[voting.c][0];
    info.appendChild(d);
    info.appendChild(el("span", "", t("vote.person", { n: voting.n }) + " · " + t("vote.left", { n: left, per: voting.per })));
    bar.appendChild(info);
    bar.appendChild(textBtn("txt-btn", t("vote.next"), nextPerson));
    bar.appendChild(textBtn("txt-btn", t("vote.results"), openResults));
    bar.appendChild(textBtn("txt-btn", t("vote.done"), stopVote));
  }
  function itemOf(o) {
    var it = K.items([o])[0];
    if (it) return it;
    return { text: o.k === "image" ? t("res.picture") : t("res.noText"), note: "" };
  }
  function votesText(n) { return n === 1 ? t("res.n1") : t("res.n", { n: n }); }
  function openResults() {
    var ranked = K.ranked(objs(), measure);
    var dlg = makeDialog("wb-results", t("res.title"));
    if (!ranked.length) dlg.appendChild(el("p", "dlg-sub", t("res.empty")));
    else {
      var ul = el("ul", "pick-list");
      ranked.forEach(function (r) {
        var it = itemOf(r.o), li = el("li");
        var pb = li.appendChild(pickBtn(it.text, it.note, r.n, function () {
          dlg.close();
          if (voting) stopVote();
          setTool("select");
          sel = [r.id];
          reveal(r.id, true);
          announce();
          render();
        }));
        pb.setAttribute("aria-label", it.text + ", " + votesText(r.n));
        ul.appendChild(li);
      });
      dlg.appendChild(ul);
    }
    var acts = el("div", "dlg-actions wrap");
    if (ranked.length && sendApi()) {
      acts.appendChild(textBtn("dlg-btn", t("res.send"), function () {
        dlg.close();
        sendItems(ranked.map(function (r) {
          var it = itemOf(r.o);
          return { text: it.text, note: (votesText(r.n) + (it.note ? "\n" + it.note : "")).slice(0, 1000) };
        }));
      }));
    }
    var dots = objs().filter(K.isDot);
    if (dots.length) {
      acts.appendChild(textBtn("dlg-btn danger", t("res.clear"), function () {
        dlg.close();
        var rows = {};
        dots.forEach(function (o) { rows[o.id] = null; });
        if (commit(rows)) {
          var h = H(), step = h.u[h.u.length - 1];
          toast(t("res.cleared"), function () { if (H() === h && h.u[h.u.length - 1] === step) undo(); });
        }
        render();
      }));
    }
    acts.appendChild(textBtn("dlg-btn", t("close"), function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ---- Notes to other apps (BR-SEND items: To-Do, Kanban, …) ----
  function sendItems(items) {
    var api = sendApi();
    if (!api) { toast(t("send.none")); return; }
    if (!items.length) { toast(t("send.empty")); return; }
    api.open({ kind: "items", data: { title: boardTitle(), items: items.slice(0, 200) } });
  }

  // ---- A frame to Atelier (BR-MK-AT's newPicture: a new design) ----
  function frameToAtelier(f) {
    var p = shell();
    if (!p || !atelierInstalled()) { toast(t("at.none")); return; }
    if (!fsApi()) { toast(t("at.nofs")); return; }
    var title = f.tx || boardTitle();
    var r = exportSvg(C.inFrame(objs(), f, measure), true, title);
    if (!r) return;
    toast(t("at.making"));
    Promise.all([toPng(r, true), loadScript("../designkit/assets.js")]).then(function (res) {
      var png = res[0], AS = window.orosDK && window.orosDK.assets;
      if (!png || !AS) throw new Error("png");
      var file;
      try { file = new File([png.blob], fileBase(title) + ".png", { type: "image/png" }); }
      catch (e) { file = png.blob; file.name = fileBase(title) + ".png"; }
      return AS.importFile(file).then(function (a) {
        p.__orosOpenAt("atelier", { newPicture: { path: AS.FOLDER + "/" + a.id, w: a.w, h: a.h, name: title.slice(0, 120) } });
        toast(t("at.done"));
      });
    }).catch(function (e) {
      console.error("[orOS] whiteboard: frame to Atelier failed", e);
      toast(e && e.message === "nofs" ? t("at.nofs") : t("at.fail"));
    });
  }

  // ---- Diagram shapes (wave DG1): the symbol library ----
  // change: the picked symbol goes to the selected shapes; else a new
  // shape of it is put in the middle of the screen.
  function kindName(o) { return C.symOf(o) ? t("sym." + o.sym) : t("k." + o.k); }
  function foldName(s) { return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function symTile(id, fn) {
    var s = C.SYMS[id], name = t("sym." + id);
    var b = textBtn("lib-tile", "", fn);
    b.setAttribute("aria-label", name);
    b.title = name;
    var sample = { id: "pv", b: "-", k: "shape", shp: s[1], sym: id, f: "soft", c: "blue", x: 0, y: 0, w: s[2], h: s[3], z: 0,
      tx: id === "class" || id === "interface" ? "\n--\n\n--\n" : "" };
    var sv = document.createElementNS(SVGNS, "svg");
    sv.setAttribute("viewBox", "-4 -4 " + (s[2] + 8) + " " + (s[3] + 8));
    sv.setAttribute("aria-hidden", "true");
    C.scene([sample], { measure: measure }).forEach(function (nd) { sv.appendChild(build(nd)); });
    b.appendChild(sv);
    b.appendChild(el("span", "lib-name", name));
    return b;
  }
  function openLibrary(change) {
    var dlg = makeDialog("wb-lib", t("lib.title"));
    dlg.classList.add("wb-lib");
    dlg.appendChild(el("p", "dlg-sub", t(change ? "lib.howChange" : "lib.how")));
    var q = el("input", "lib-q");
    q.type = "search";
    q.id = "wb-lib-q";
    q.setAttribute("aria-label", t("lib.search"));
    q.placeholder = t("lib.search");
    q.autocomplete = "off";
    dlg.appendChild(q);
    var box = el("div", "lib-box"), none = el("p", "dlg-sub", t("lib.none"));
    none.hidden = true;
    var tiles = [];
    C.SYM_GROUPS.forEach(function (g) {
      var sec = el("section", "lib-g"), h = el("h3", "lib-gh", t("lib.g." + g)), grid = el("div", "lib-grid");
      h.id = "wb-lib-" + g;
      sec.setAttribute("aria-labelledby", h.id);
      sec.appendChild(h);
      C.SYM_IDS.filter(function (id) { return C.SYMS[id][0] === g; }).forEach(function (id) {
        var tile = symTile(id, function () { dlg.close(); if (change) setSym(id); else addSym(id); });
        tiles.push({ el: tile, sec: sec, key: foldName([t("sym." + id), STR.en["sym." + id], id, t("lib.g." + g), STR.en["lib.g." + g]].join(" ")) });
        grid.appendChild(tile);
      });
      sec.appendChild(grid);
      box.appendChild(sec);
    });
    box.appendChild(none);
    dlg.appendChild(box);
    q.addEventListener("input", function () {
      var words = foldName(q.value).split(/\s+/).filter(Boolean), shown = 0, secs = [];
      tiles.forEach(function (x) {
        var on = words.every(function (w) { return x.key.indexOf(w) >= 0; });
        x.el.hidden = !on;
        if (on) { shown++; if (secs.indexOf(x.sec) < 0) secs.push(x.sec); }
      });
      tiles.forEach(function (x) { x.sec.hidden = secs.indexOf(x.sec) < 0; });
      none.hidden = shown > 0;
    });
    var acts = el("div", "dlg-actions");
    acts.appendChild(textBtn("dlg-btn", t("close"), function () { dlg.close(); }));
    dlg.appendChild(acts);
    // A phone keeps its keyboard down until the search is tapped: the
    // dialog opens with the first shape focused instead.
    if (isTouch && tiles.length) tiles[0].el.autofocus = true;
    showDialog(dlg);
  }
  // A new shape of the symbol, in the middle of the screen, selected.
  function addSym(id) {
    var s = C.SYMS[id], r = stageRect(), c = toWorld(r.left + r.width / 2, r.top + r.height / 2), oid = newId(), rows = {};
    var tx = id === "class" ? t("lib.classTx") : id === "interface" ? t("lib.ifaceTx") : "";
    rows[oid] = { id: oid, b: board || "-", k: "shape", shp: s[1], sym: id, f: "soft", c: prefs.line === "ink" ? "blue" : prefs.line,
      x: r1(c.x - s[2] / 2), y: r1(c.y - s[3] / 2), w: s[2], h: s[3], tx: tx, z: zTop() };
    if (voting) stopVote();
    setTool("select");
    if (!commit(rows)) return;
    sel = [oid];
    say(t("lib.added", { name: t("sym." + id) }));
    render();
  }
  function setSym(id) {
    var s = C.SYMS[id];
    each(["shape"], function (o) { o.sym = id; o.shp = s[1]; });
    render();
  }

  // ---- Templates ----
  function openTemplates() {
    var dlg = makeDialog("wb-tpl", t("tpl.title"));
    var ul = el("ul", "tpl-list");
    K.TEMPLATES.forEach(function (k) {
      var li = el("li");
      li.appendChild(pickBtn(t("tpl." + k), t("tpl." + k + ".d"), null, function () { dlg.close(); addTemplate(k); }));
      ul.appendChild(li);
    });
    dlg.appendChild(ul);
    var acts = el("div", "dlg-actions");
    acts.appendChild(textBtn("dlg-btn", t("close"), function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }
  function addTemplate(kind) {
    var L = {};
    ["brainstorm", "retro", "swot", "roadmap", "topic", "well", "better", "actions", "s", "w", "o", "t", "now", "next", "later", "time"]
      .forEach(function (k) { L[k] = t("tpl." + k); });
    insertObjs(K.template(kind, L, newId), t("tpl.added"));
  }

  // ---- draw.io files and Mermaid text (DG4, diagram.js) ----
  // Raw deflate (draw.io's compressed pages) with the browser's own
  // DecompressionStream; older browsers get dio.old.
  function inflateRaw(bytes) {
    if (typeof DecompressionStream !== "function") return Promise.reject(new Error("old"));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  }
  function openDrawio() {
    readDiagram(localPickFile(".drawio,.xml,.svg,.vsdx,.vsd,application/xml,text/xml,image/svg+xml,application/vnd.ms-visio.drawing"));
  }
  // A picked file, or one handed over by the shell ("Open with", Files,
  // the single app: { openFile: { token } }), becomes new boards.
  function readDiagram(picked) {
    var file;
    Promise.resolve(picked).then(function (f) {
      if (!f) return null;
      file = f;
      if (/\.vsd$/i.test(f.name || "")) throw new Error("vsd");
      var vsdx = /\.vsdx$/i.test(f.name || "");
      return (vsdx ? loadScript("../designkit/zipin.js") : Promise.resolve()).then(function () { return loadScript("diagram.js"); }).then(function () {
        var D = window.WhiteboardDiagram;
        if (vsdx) return D.readVsdx(f, newId);
        if (f.size > D.MAX_FILE) throw new Error("big");
        return f.text().then(function (txt) { return D.readDrawio(txt, inflateRaw, newId); });
      });
    }).then(function (res) {
      if (!res) return;
      var d = data, now = Date.now(), first = "", base = String(file.name || "").replace(/\.(drawio|xml|svg|vsdx)$/i, "").replace(/\.drawio$/i, "");
      res.pages.forEach(function (pg, i) {
        var id = newId(), rows = {};
        d = C.putBoard(d, id, (pg.name && res.pages.length > 1 ? (base ? base + " · " : "") + pg.name : base || pg.name || t("board.untitled")).slice(0, 120), now);
        pg.objs.forEach(function (o) { o.b = id; rows[o.id] = o; });
        d = C.apply(d, rows, now);
        if (!i) first = id;
      });
      if (!save(d)) return;
      openBoard(first);
      var msg = res.pages.length > 1 ? t("dio.added", { n: res.pages.length }) : t("dio.added1");
      if (res.simplified) msg += " " + t("dio.simpl", { n: res.simplified });
      if (res.skipped) msg += " " + t("dio.skip", { n: res.skipped });
      if (res.cut) msg += " " + t("dio.cut");
      toast(msg);
    }).catch(function (e) {
      var m = e && e.message;
      toast(t(m === "big" || m === "toobig" ? "dio.big" : m === "old" ? "dio.old" : m === "vsd" ? "dio.vsd" : "dio.bad"));
      if (m !== "big" && m !== "toobig" && m !== "old" && m !== "vsd") console.warn("[orOS] whiteboard: draw.io", e);
    });
  }
  function openMermaid() {
    loadScript("diagram.js").then(function () {
      var dlg = makeDialog("wb-mermaid", t("mmd.title"));
      var form = el("form");
      var lbl = el("label", "fld-lbl", t("mmd.lbl")), ta = el("textarea", "mmd-text");
      ta.id = "wb-mmd-text"; lbl.htmlFor = ta.id;
      ta.rows = 10; ta.spellcheck = false; ta.maxLength = window.WhiteboardDiagram.MAX_MERMAID;
      ta.placeholder = t("mmd.hint");
      ta.setAttribute("autocapitalize", "off");
      form.appendChild(lbl); form.appendChild(ta);
      var acts = el("div", "dlg-actions"), ok = textBtn("dlg-btn primary", t("mmd.draw"));
      ok.type = "submit";
      acts.appendChild(ok);
      acts.appendChild(textBtn("dlg-btn", t("cancel"), function () { dlg.close(); }));
      form.appendChild(acts);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var res = window.WhiteboardDiagram.readMermaid(ta.value, newId);
        if (res.err) { toast(t("mmd.bad")); ta.focus(); return; }
        dlg.close();
        insertObjs(res.objs, t("mmd.added", { n: res.nodes }) + (res.cut ? " " + t("mmd.cut") : ""));
      });
      dlg.appendChild(form);
      showDialog(dlg);
      ta.focus();
    }).catch(function (e) { console.error("[orOS] whiteboard: diagram.js", e); toast(t("dio.bad")); });
  }

  // ---- Bring in a mind map (read only: oros-mindmap-data) ----
  function openMindmap() {
    loadScript("../mindmap/mm-core.js").then(function () {
      var MM = window.MMCore, md;
      var raw = JSON.parse(localStorage.getItem("oros-mindmap-data") || "null");
      md = MM.merge(MM.emptyData(), raw && typeof raw === "object" ? raw : MM.emptyData());
      var maps = (md.maps || []).map(function (mp) {
        var R = MM.resolve(md, mp.id);
        return { id: mp.id, R: R, name: MM.title(R.root.text, 120) || t("mm.untitled") };
      }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      var dlg = makeDialog("wb-mind", t("mm.title"));
      if (!maps.length) dlg.appendChild(el("p", "dlg-sub", t("mm.none")));
      else {
        var ul = el("ul", "pick-list");
        maps.forEach(function (mp) {
          var li = el("li");
          li.appendChild(pickBtn(mp.name, t("mm.count", { n: mp.R.count }), null, function () { dlg.close(); addMindmap(mp); }));
          ul.appendChild(li);
        });
        dlg.appendChild(ul);
      }
      var acts = el("div", "dlg-actions");
      acts.appendChild(textBtn("dlg-btn", t("close"), function () { dlg.close(); }));
      dlg.appendChild(acts);
      showDialog(dlg);
    }).catch(function (e) { console.error("[orOS] whiteboard: mind maps", e); toast(t("mm.fail")); });
  }
  function addMindmap(mp) {
    var R = mp.R, n = 0;
    // one more node than the cap, so fromTree knows it was cut
    function tree(id, depth) {
      var nd = R.N[id];
      n++;
      var out = { tx: ((nd.emoji ? nd.emoji + " " : "") + (nd.text || "")).trim(), kids: [] };
      if (id === R.root.id && !out.tx) out.tx = mp.name;
      (R.kids[id] || []).forEach(function (k) { if (n <= K.MAX_TREE && depth < 200) out.kids.push(tree(k, depth + 1)); });
      return out;
    }
    var res = K.fromTree(tree(R.root.id, 0), newId);
    insertObjs(res.objs, t("mm.added", { n: res.count }) + (res.cut ? " " + t("mm.cut", { n: K.MAX_TREE }) : ""));
  }

  // ---- Timer (device-local, prefs.timer = { end, left, dur }) ----
  // running: end > 0; paused: left > 0; time is up: dur > 0 only.
  var tmTimer = 0, tmFlash = false;
  function openTimer() {
    var dlg = makeDialog("wb-timer", t("tm.title"));
    var pre = el("div", "presets");
    [1, 2, 3, 5, 10, 15, 25].forEach(function (n) {
      pre.appendChild(textBtn("dlg-btn", t("tm.preset", { n: n }), function () { dlg.close(); startTimer(n); }));
    });
    dlg.appendChild(pre);
    var form = el("form");
    var lbl = el("label", "fld-lbl", t("tm.min"));
    var inp = el("input");
    inp.type = "number"; inp.min = "1"; inp.max = "180"; inp.step = "1";
    inp.id = "wb-tm-min"; lbl.htmlFor = inp.id;
    inp.value = String(Math.max(1, Math.round((prefs.timer.dur || 300000) / 60000)));
    form.appendChild(lbl);
    form.appendChild(inp);
    var acts = el("div", "dlg-actions");
    var ok = textBtn("dlg-btn primary", t("tm.start"));
    ok.type = "submit";
    acts.appendChild(ok);
    acts.appendChild(textBtn("dlg-btn", t("cancel"), function () { dlg.close(); }));
    form.appendChild(acts);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var n = Math.max(1, Math.min(180, Math.round(+inp.value) || 5));
      dlg.close();
      startTimer(n);
    });
    dlg.appendChild(form);
    showDialog(dlg);
  }
  function setTimer(tm) { prefs.timer = tm; tmFlash = false; savePrefs(); timerTick(); }
  function startTimer(min) { setTimer({ end: Date.now() + min * 60000, left: 0, dur: min * 60000 }); }
  function pauseTimer() { var tm = prefs.timer; if (tm.end) setTimer({ end: 0, left: K.remaining(tm, Date.now()), dur: tm.dur }); }
  function resumeTimer() { var tm = prefs.timer; if (tm.left) setTimer({ end: Date.now() + tm.left, left: 0, dur: tm.dur }); }
  function addMinute() {
    var tm = prefs.timer;
    if (tm.end) setTimer({ end: tm.end + 60000, left: 0, dur: tm.dur + 60000 });
    else if (tm.left) setTimer({ end: 0, left: tm.left + 60000, dur: tm.dur + 60000 });
  }
  function stopTimer() { setTimer({ end: 0, left: 0, dur: 0 }); }
  function timerTick() {
    clearTimeout(tmTimer);
    var tm = prefs.timer, now = Date.now();
    if (tm.end) {
      var left = tm.end - now;
      if (left <= 0) {
        var late = now - tm.end;
        prefs.timer = { end: 0, left: 0, dur: tm.dur };
        savePrefs();
        if (late < 60000) ring();
      } else tmTimer = setTimeout(timerTick, Math.min(1000, (left % 1000) || 1000) + 5);
    }
    paintTimer();
  }
  function ring() {
    tmFlash = true;
    say(t("tm.up"));
    toast(t("tm.up"));
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200]); } catch (e) { /* no vibration */ }
    try {
      var AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
      [0, 0.35, 0.7].forEach(function (at) {
        var o = ac.createOscillator(), g = ac.createGain();
        o.type = "sine";
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, ac.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + at + 0.25);
        o.connect(g); g.connect(ac.destination);
        o.start(ac.currentTime + at); o.stop(ac.currentTime + at + 0.3);
      });
      setTimeout(function () { try { ac.close(); } catch (e) { /* closed */ } }, 1500);
    } catch (e) { /* no sound here */ }
  }
  function paintTimer() {
    var box = $("timer"), tm = prefs.timer;
    if (!tm.dur) { box.hidden = true; box.textContent = ""; box.dataset.state = ""; return; }
    var state = tm.end ? "run" : tm.left ? "pause" : "up";
    var text = state === "up" ? t("tm.up") : K.clock(K.remaining(tm, Date.now()));
    box.hidden = false;
    box.classList.toggle("up", state === "up");
    box.classList.toggle("flash", state === "up" && tmFlash);
    if (box.dataset.state !== state + LANG) {
      box.dataset.state = state + LANG;
      box.textContent = "";
      box.appendChild(el("span", "tm-clock"));
      if (state === "run") box.appendChild(iconBtn("icon-btn", "pause", t("tm.pause"), pauseTimer));
      if (state === "pause") box.appendChild(iconBtn("icon-btn", "play", t("tm.resume"), resumeTimer));
      if (state !== "up") box.appendChild(iconBtn("icon-btn", "plus", t("tm.add"), addMinute));
      box.appendChild(iconBtn("icon-btn", "close", t("tm.stop"), stopTimer));
    }
    box.firstChild.textContent = text;
    box.setAttribute("aria-label", state === "up" ? t("tm.up") : t("tm.label", { left: text }));
  }

  // ---------- 14. Keyboard ----------
  var spaceDown = false;
  function inField(e) {
    var tag = e.target && e.target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable);
  }
  var KEY_TOOLS = { KeyV: "select", KeyH: "hand", KeyN: "note", KeyT: "text", KeyS: "shape", KeyA: "arrow", KeyP: "pen", KeyF: "frame" };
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
      if (document.querySelector("dialog[open]")) return;
      var mod = e.ctrlKey || e.metaKey;
      if (popOpen && e.code === "Escape") { e.preventDefault(); closePop(); return; }
      if (e.target === $("editor")) {
        if (e.code === "Escape" || (e.code === "Enter" && (mod || (editing && (editing.obj.k === "frame" || editing.obj.k === "arrow"))))) {
          e.preventDefault();
          endEdit();
        }
        return;
      }
      if (inField(e) || e.altKey) return;
      if (mod && e.code === "KeyZ") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.code === "KeyY") { e.preventDefault(); redo(); return; }
      if (mod && e.code === "KeyA") { e.preventDefault(); setTool("select"); sel = objs().map(function (o) { return o.id; }); announce(); render(); return; }
      if (mod && e.code === "KeyD") { e.preventDefault(); duplicate(); return; }
      if (mod && (e.code === "KeyC" || e.code === "KeyX")) {
        if (!sel.length) return;
        clip = sel.map(objById).filter(Boolean).map(clone);
        if (e.code === "KeyX") removeSel();
        e.preventDefault();
        return;
      }
      if (mod) return;
      if (e.code === "Space" && (document.activeElement === $("svg") || document.activeElement === document.body)) { e.preventDefault(); spaceDown = true; return; }
      if (e.code === "Escape") {
        if (gesture) { cancelGesture(); return; }
        if (voting) { stopVote(); return; }
        if (sel.length) { sel = []; announce(); render(); return; }
        if (tool !== "select") setTool("select");
        return;
      }
      if (e.code === "Delete" || e.code === "Backspace") { if (sel.length) { e.preventDefault(); removeSel(); } return; }
      if (e.code === "Enter" && sel.length === 1) { e.preventDefault(); startEdit(sel[0]); return; }
      if (e.code === "Tab" && document.activeElement === $("svg")) {
        var list = objs();
        if (!list.length) return;
        e.preventDefault();
        var i = sel.length === 1 ? list.map(function (o) { return o.id; }).indexOf(sel[0]) : -1;
        i = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i + 1) % list.length;
        sel = [list[i].id];
        reveal(sel[0]);
        announce();
        render();
        return;
      }
      var step = e.shiftKey ? 1 : 10;
      var arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (arrows[e.code] && sel.length) { e.preventDefault(); nudge(arrows[e.code][0], arrows[e.code][1]); return; }
      if (e.code === "Equal" || e.code === "NumpadAdd") { zoomAt(1.2); return; }
      if (e.code === "Minus" || e.code === "NumpadSubtract") { zoomAt(1 / 1.2); return; }
      if (e.code === "Digit0") { zoomAt(1 / view.s); return; }
      if (e.code === "Digit1") { fit(); return; }
      if (e.code === "KeyI") { pickPicture(); return; }
      if (e.code === "KeyL") { openLibrary(sel.some(function (id) { var o = objById(id); return o && o.k === "shape"; })); return; }
      if (KEY_TOOLS[e.code]) { if (voting) stopVote(); setTool(KEY_TOOLS[e.code]); }
    });
    document.addEventListener("keyup", function (e) { if (e.code === "Space") spaceDown = false; });
    // Pasting: copied objects of this board, or a picture
    document.addEventListener("paste", function (e) {
      if (inField(e) || document.querySelector("dialog[open]")) return;
      var files = [];
      var items = e.clipboardData && e.clipboardData.items ? e.clipboardData.items : [];
      for (var i = 0; i < items.length; i++) if (items[i].kind === "file" && /^image\//.test(items[i].type)) files.push(items[i].getAsFile());
      if (files.length) { e.preventDefault(); addPictures(files); return; }
      if (clip && clip.length) { e.preventDefault(); paste(clip, 24); }
    });
  }

  // ---------- 15. Wiring ----------
  function applyI18n() {
    document.documentElement.lang = LANG;
    document.title = t("app.name") + " · orOS";
    setIcon("undo-btn", "undo", t("btn.undo"));
    setIcon("redo-btn", "redo", t("btn.redo"));
    setIcon("pic-btn", "image", t("btn.pic"));
    setIcon("export-btn", "exp", t("btn.export"));
    setIcon("more-btn", "more", t("btn.more"));
    setIcon("zoom-in", "plus", t("btn.zoomIn"));
    setIcon("zoom-out", "minus", t("btn.zoomOut"));
    setIcon("fit-btn", "fit", t("btn.fit"));
    $("zoom-pct").title = t("btn.zoom100");
    $("zoom-pct").setAttribute("aria-label", t("btn.zoom100"));
    $("board-btn").title = t("boards.title");
    $("board-btn").insertAdjacentHTML("afterbegin", ICONS.boards);   // static icon markup only
    $("stage").setAttribute("data-drop", t("drop"));
  }

  function wire() {
    var svg = $("svg");
    svg.addEventListener("pointerdown", onDown);
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", function (e) { delete pts[e.pointerId]; if (gesture && gesture.type !== "pinch") cancelGesture(); else if (!Object.keys(pts).length) gesture = null; });
    // Double tap / click on an object edits it (onUp); a mouse double
    // click on an empty spot adds a sticky note (touch: onUp too).
    svg.addEventListener("dblclick", function (e) {
      if (!isTouch && !hitId(e.target) && tool === "select" && !editing) addAt("note", toWorld(e.clientX, e.clientY));
    });
    svg.addEventListener("wheel", function (e) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)), e.clientX, e.clientY);
      else {
        var k = e.deltaMode ? 20 : 1;
        view.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
        view.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
        viewChanged();
      }
    }, { passive: false });
    svg.addEventListener("contextmenu", function (e) {
      e.preventDefault();
      // ASK-AI (Chris 2026-12-21): the AI line about the object under the
      // click (or the selection, or the board); read_in_app's ids
      var A = window.orosAskAI;
      if (!A || typeof A.on !== "function" || !A.on() || !board) return;
      var hid = hitId(e.target), ids = hid ? [hid] : sel.slice();
      var one = ids.length === 1 ? objById(ids[0]) : null, b = C.board(data, board);
      A.open({ kind: !ids.length ? "page" : !one ? "element" : one.k === "image" ? "image" : one.k === "frame" ? "frame" : one.tx ? "text" : "shape",
               label: one && one.tx ? String(one.tx).replace(/\s+/g, " ").slice(0, 40) : "", ids: ids,
               doc: b ? String(b.name || "") : "" }, e);
    });
    var stage = $("stage");
    stage.addEventListener("dragover", function (e) { e.preventDefault(); stage.classList.add("drop"); });
    stage.addEventListener("dragleave", function (e) { if (e.target === stage || e.target === svg) stage.classList.remove("drop"); });
    stage.addEventListener("drop", function (e) {
      e.preventDefault();
      stage.classList.remove("drop");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addPictures(e.dataTransfer.files, toWorld(e.clientX, e.clientY));
    });
    $("editor").addEventListener("blur", function () { if (editing) endEdit(); });
    $("editor").addEventListener("input", function () { if (editing && editing.obj.k === "text") placeEditor(); });
    $("board-btn").addEventListener("click", openBoards);
    $("undo-btn").addEventListener("click", undo);
    $("redo-btn").addEventListener("click", redo);
    $("pic-btn").addEventListener("click", pickPicture);
    $("export-btn").addEventListener("click", function () { openExport(); });
    $("more-btn").addEventListener("click", openMore);
    $("zoom-in").addEventListener("click", function () { zoomAt(1.25); });
    $("zoom-out").addEventListener("click", function () { zoomAt(1 / 1.25); });
    $("zoom-pct").addEventListener("click", function () { zoomAt(1 / view.s); });
    $("fit-btn").addEventListener("click", fit);
    document.addEventListener("pointerdown", function (e) {
      if (popOpen && !popOpen.contains(e.target) && !e.target.closest("#ctx")) closePop();
    }, true);
    window.addEventListener("resize", function () { paintView(); });
    wireKeyboard();
  }

  // ---------- 16. Deep link: search hits and other apps ----------
  // target = { board, obj? }. Unknown ids are ignored.
  // { edit } / { editUndo }: the Assistant's changes (assist.js).
  window.__orosOpenAt = function (target) {
    if (target && (target.edit || target.editUndo)) { assistRun(target); return; }
    // { openFile: { token } }: a .drawio / .vsdx from "Open with" or
    // Files (fileopen.js HANDLERS, wave 2 of the files gap review).
    if (target && target.openFile && typeof target.openFile.token === "string") {
      if (editing || document.querySelector("dialog[open]")) return;
      var f = null;
      try { var p = window.parent; if (p && p !== window && typeof p.__orosTakeFile === "function") f = p.__orosTakeFile(target.openFile.token); } catch (e) { f = null; }
      if (f) readDiagram(f); else toast(t("dio.bad"));
      return;
    }
    // "Send to an app" (BR-SEND): { addNotes: { notes: [{ tx }] ≤ 50 } }:
    // sticky notes in a grid at the middle of the open board's view,
    // selected, one step of Undo (the toast offers it too).
    if (target && target.addNotes && Array.isArray(target.addNotes.notes)) { addNotes(target.addNotes.notes); return; }
    if (!target || typeof target.board !== "string" || !C.board(data, target.board)) return;
    if (editing || document.querySelector("dialog[open]")) return;
    if (target.board !== board) openBoard(target.board);
    if (typeof target.obj === "string" && objById(target.obj)) {
      setTool("select");
      sel = [target.obj];
      setTimeout(function () { reveal(target.obj, true); announce(); render(); }, 0);
    }
  };

  function addNotes(list) {
    var notes = list.filter(function (n) { return n && typeof n.tx === "string" && n.tx.trim(); }).slice(0, 50);
    if (!notes.length) return;
    endEdit(true);
    if (!ensureBoard()) return;
    var r = stageRect(), mid = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    var cols = Math.min(5, Math.ceil(Math.sqrt(notes.length))), gap = 220;
    var rows = Math.ceil(notes.length / cols), rows2 = {}, ids = [], z = zTop();
    notes.forEach(function (n, i) {
      var id = newId(), cx = i % cols, cy = Math.floor(i / cols);
      rows2[id] = { id: id, b: board, k: "note", x: r1(mid.x - cols * gap / 2 + cx * gap + 10), y: r1(mid.y - rows * gap / 2 + cy * gap + 10),
        w: 200, h: 200, tx: n.tx.replace(/\r\n?/g, "\n").slice(0, C.MAX_TEXT), c: prefs.note, z: z + i };
      ids.push(id);
    });
    if (!commit(rows2)) return;
    setTool("select");
    sel = ids;
    render();
    toast(t(ids.length === 1 ? "send.note1" : "send.notes").replace("{n}", String(ids.length)), undo);
  }

  // The Assistant's changes (AS-EDIT, assist.js), loaded on the first
  // request with commands.js.
  window.WhiteboardAssistHost = {
    t: t, toast: function (msg) { toast(msg); }, undoToast: toast,
    data: function () { return data; },
    pid: function () { return board; },
    busy: function () { return !!gesture || !!editing; },
    open: function (id) { if (C.board(data, id)) openBoard(id); },
    // GX-3: the open board as a file, as Export makes it → { name, blob } | null
    exportAs: function (fmt) {
      if (!FMT[fmt]) return Promise.resolve(null);
      return buildExport(fmt, "all", true).then(function (x) { return x ? { name: x.name, blob: x.blob } : null; });
    },
    // next = the whole data; withUndo = the open board changed (one
    // step of the board's own Undo).
    set: function (next, withUndo) {
      var step = null;
      if (withUndo && board) {
        var was = {}, now = {}, before = {}, after = {};
        objs().forEach(function (o) { was[o.id] = o; });
        C.objsOf(next, board).forEach(function (o) { now[o.id] = o; });
        Object.keys(was).concat(Object.keys(now)).forEach(function (id) {
          var a = was[id] || null, b = now[id] || null;
          if (JSON.stringify(a) === JSON.stringify(b) || Object.prototype.hasOwnProperty.call(before, id)) return;
          before[id] = a ? clone(a) : null;
          after[id] = b ? clone(b) : null;
        });
        if (Object.keys(before).length) step = { before: before, after: after };
      }
      if (!save(next)) return;
      if (step) {
        var h = H();
        h.u.push(step);
        if (h.u.length > 100) h.u.shift();
        h.r = [];
      }
      if (board && !C.board(data, board)) openBoard(firstBoard());
      sel = sel.filter(function (id) { return !!objById(id); });
      updateButtons();
      render();
    }
  };
  function assistLoad() {
    if (window.WhiteboardAssist) return Promise.resolve(window.WhiteboardAssist);
    return (window.orosRecipes ? Promise.resolve() : loadScript("../recipes/core.js"))
      .then(function () { return loadScript("diagram.js"); }).then(function () { return loadScript("commands.js"); }).then(function () { return loadScript("assist.js"); }).then(function () {
        if (!window.WhiteboardAssist) throw new Error("assist");
        return window.WhiteboardAssist;
      });
  }
  // { edit: { key, chat, docs, steps } } | { editUndo: { key, tok } }
  function assistRun(tg) {
    assistLoad().then(function (A) {
      if (tg.edit) A.edit(tg.edit); else A.undo(tg.editUndo);
    }, function () { toast(t("as.bad")); });
  }

  function takePending() {
    try {
      var p = window.parent;
      if (p && p !== window && typeof p.__orosTakeTarget === "function") {
        var pending = p.__orosTakeTarget(APP_ID);
        if (pending) window.__orosOpenAt(pending);
      }
    } catch (e) { /* standalone */ }
  }

  // ---------- 17. Boot (last, after every declaration) ----------
  function boot() {
    load();
    applyI18n();
    wire();
    registerSync();
    inheritPalette();
    watchPalette();
    tool = prefs.tool;
    $("svg").setAttribute("data-tool", tool);
    openBoard(firstBoard());
    if (!board) { var r = stageRect(); view = { x: r.width / 2, y: r.height / 2, s: 1 }; }
    render();
    timerTick();
    takePending();
  }
  boot();
})();
