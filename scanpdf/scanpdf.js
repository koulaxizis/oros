// ============================================================
// orOS Scanner & PDF — App logic (v1.3.0, waves 1-4: PDF tools,
// signing, page numbers, watermark, compress, camera scan, OCR)
// Everything happens on this device: nothing is uploaded.
//   - Add PDFs and pictures (picker, drag and drop, Files › Open
//     with, the shell's file-open). Every page shows as a card with
//     a thumbnail (PDF.js renders, vendor/pdfjs; pictures are drawn).
//   - Edit the page list: select (tap, Shift+click for a run), move
//     earlier / later or drag, rotate, duplicate, delete; Undo/Redo.
//   - Save PDF: every page in list order as one PDF (merge); Extract:
//     the selected pages as a new PDF; Split: each page, every N
//     pages or ranges ("1-3, 5, 8-") into several PDFs (.zip or a
//     folder in Files). Pictures become pages (A4, Letter or the
//     picture's shape; margins). pdf-lib (vendor/pdf-lib, MIT) writes.
//   - Save to the device (orosDialog.saveFile, R33) or into Files
//     (/internal/PDF/).
//   - Wave 2: the page editor puts signatures (drawn, typed or from a
//     photo), text and the date on pages (p.ov, see core.js); Options
//     add page numbers, a watermark, title and author; Save can make
//     the PDF smaller (pages rendered to JPEG). Text is drawn with
//     Noto Sans through @pdf-lib/fontkit (vendor/pdf-lib, MIT), both
//     loaded only when needed.
// Your files are never changed. Encrypted PDFs are refused (their
// pages can't be copied without the password).
// Data: nothing synced. Device-local (R10): oros-scanpdf-prefs
// { size, orient, margin, dest, cmp }, oros-scanpdf-sigs (saved
// signatures, at most 6, PNG data: URLs; never synced on purpose). Sync exemption: the app keeps no
// user data of its own; results live in Files (Vault Drive when on)
// or wherever the user saves them.
// Notifications: none (exemption, Checklist B item 9): the work is
// done while the app is open.
// Deep link: __orosOpenAt("scanpdf", { paths: [orOS disk paths] }) or
// { openFile: { token } } (a File held by the shell); { files: [File] }
// when called on this window directly.
// Sections:
//   1. Constants, i18n, helpers
//   2. Prefs
//   3. Sources: adding PDFs and pictures
//   4. Thumbnails
//   5. Page list: render, select, edit, drag
//   6. Building and saving PDFs
//   7. Dialogs: save, split, options, clear
//   7b. Page editor: signatures, text, date
//   7c. Signatures: the library and making one
//   8. Toast + busy
//   9. Keyboard (Contract Β)
//  10. Palette + deep link
//  11. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var C = window.ScanPdfCore;
  var OPS = window.ScanPdfOps;
  var O = window.ScanPdfOcr;

  // ---------- 1. Constants, i18n, helpers ----------
  var SCRIPT_V = (function () {
    var m = ((document.currentScript && document.currentScript.src) || "").match(/[?&]v=([^&#]+)/);
    return m ? decodeURIComponent(m[1]) : "";
  })();

  function appLang() {
    // orosI18n (../i18n.js): the full language code, a pack language included.
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") ||
              (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = appLang();

  var STRINGS = {
    en: {
      "app.name": "Scanner & PDF",
      "app.sub": "Scan, merge, split, sign and arrange PDF pages",
      "btn.add": "Add PDFs or pictures", "btn.addMore": "Add more", "btn.split": "Split", "btn.save": "Save PDF",
      "btn.cancel": "Cancel", "btn.undo": "Undo", "btn.redo": "Redo", "btn.addIcon": "Add files",
      "btn.clear": "Clear the list", "btn.selAll": "Select all", "btn.selNone": "Select none",
      "btn.left": "Move earlier", "btn.right": "Move later", "btn.rotl": "Rotate left", "btn.rotr": "Rotate right",
      "btn.dup": "Duplicate", "btn.extract": "Save the selected pages as a new PDF", "btn.del": "Delete",
      "btn.saveIt": "Save", "btn.splitIt": "Split", "btn.done": "Done", "btn.clearIt": "Clear",
      "drop.title": "Drop PDFs or pictures here",
      "drop.hint": "Merge PDFs, split them, take pages out, put them in another order or turn them, sign them, number the pages, make them smaller, read the text of scans so they can be searched, and make a PDF from pictures (JPEG, PNG, WebP, GIF, BMP, AVIF).",
      "drop.local": "Everything happens on this device. Nothing is uploaded and your files are never changed.",
      "drop.veil": "Drop to add",
      "pages.hint": "Tap pages to select them, then use the buttons above. Drag a page to move it. The pen on a page signs it, adds text or draws on it.",
      "info.pages": "{n} pages", "info.pages.one": "1 page",
      "info.sel": "{n} pages · {s} selected", "info.sel.one": "1 page · {s} selected",
      "foot.files": "{n} files · {size}", "foot.files.one": "1 file · {size}",
      "card": "Page {n}, from {file}, page {p}", "card.img": "Page {n}, the picture {file}",
      "card.rot": "turned {deg}°", "card.sel": "selected",
      "pic.title": "Picture pages",
      "pic.hint": "How a picture becomes a PDF page. PDF pages and scanned pages stay as they are.",
      "pic.size": "Page size", "pic.a4": "A4", "pic.letter": "Letter", "pic.fit": "The picture's shape",
      "pic.orient": "Orientation", "pic.auto": "As the picture", "pic.portrait": "Portrait", "pic.landscape": "Landscape",
      "pic.margin": "Margin", "pic.none": "None", "pic.small": "Small", "pic.normal": "Normal",
      "save.title": "Save PDF", "save.extract": "Save the selected pages",
      "save.name": "File name", "save.where": "Where", "save.device": "On this device",
      "save.files": "In Files › {dir}", "save.filesOff": "Files is not available here.",
      "save.pages": "{n} pages go into the PDF.", "save.pages.one": "1 page goes into the PDF.",
      "split.title": "Split into several PDFs",
      "split.each": "Each page on its own", "split.every": "Every", "split.everyN": "pages",
      "split.ranges": "Page ranges", "split.rangesHint": "For example 1-3, 5, 8-",
      "split.out": "The PDFs go", "split.zip": "Into one .zip on this device", "split.folder": "Into a folder in Files › {dir}",
      "split.preview": "{n} PDFs: {list}", "split.preview.one": "1 PDF: {list}",
      "split.err.empty": "Type the pages, for example 1-3, 5.",
      "split.err.syntax": "“{at}” is not a page or a range.",
      "split.err.range": "“{at}” is outside pages 1 to {n}.",
      "split.err.number": "Type how many pages go into each PDF.",
      "clear.title": "Clear the list?",
      "clear.body": "Every page leaves the list. Your files are not changed.",
      "busy.read": "Reading {name}…", "busy.build": "Making the PDF…", "busy.split": "Making PDF {i} of {n}…",
      "busy.save": "Saving…",
      "err.locked": "{name} is locked with a password, so its pages can't be copied.",
      "err.bad": "{name} could not be read: it is damaged, or not a PDF.",
      "err.img": "{name} could not be read as a picture here.",
      "err.type": "{name} is not a PDF or a picture.",
      "err.big": "{name} is too big ({size}).",
      "err.full": "The list is full ({n} pages).",
      "err.build": "The PDF could not be made.",
      "err.write": "Could not save it in Files.",
      "err.read": "The file could not be read from Files.",
      "err.zip": "The .zip could not be made.",
      "toast.added": "{n} pages added", "toast.added.one": "1 page added",
      "toast.saved": "Saved", "toast.savedFiles": "Saved in Files › {dir}",
      "toast.split": "{n} PDFs made", "toast.undo": "Undone", "toast.redo": "Redone",
      "toast.deleted": "{n} pages deleted", "toast.deleted.one": "1 page deleted",
      "live.moved": "Moved to place {to}",
      "btn.options": "Options", "btn.edit": "Sign, write or draw", "btn.use": "Use it", "btn.close": "Close without keeping the changes",
      "card.ov": "{n} additions", "card.ov.one": "1 addition",
      "ed.title": "Page {n} of {total}", "ed.prev": "Previous page", "ed.next": "Next page",
      "ed.sig": "Signature", "ed.text": "Text", "ed.date": "Date",
      "ed.hint": "Add a signature, text, the date, a shape, a drawing or a picture, then drag it into place. Drag its corner to change its size.",
      "ed.shape": "Shape", "ed.pen": "Pen", "ed.marker": "Highlighter", "ed.cover": "Cover", "ed.pic": "Picture", "ed.shapes": "Shapes",
      "shape.rect": "Box", "shape.ellipse": "Oval", "shape.line": "Line", "shape.arrow": "Arrow", "shape.check": "Tick", "shape.cross": "Cross",
      "ed.width": "Line width", "width.thin": "Thin", "width.mid": "Medium", "width.thick": "Thick", "ed.fill": "Fill",
      "ed.unstroke": "Undo the last stroke", "ed.start": "Start of the line", "ed.end": "End of the line",
      "ed.drawHint": "Draw on the page with your finger, a stylus or the mouse. Press the button again when you're done.",
      "ed.coverHint": "A cover only hides what is under it: the page beneath stays in the PDF. To remove it for good, save with “Make it smaller”, in a document whose text you have not had read (“Make it searchable”).",
      "ed.itemPic": "Picture", "ed.itemInk": "Drawing", "ed.itemMark": "Highlight", "ed.itemCover": "Cover",
      "err.pic": "This picture could not be read.",
      "ed.newText": "Your text", "ed.textLabel": "The text", "ed.color": "Colour",
      "color.black": "Black", "color.blue": "Blue", "color.red": "Red", "color.green": "Green", "color.yellow": "Yellow", "color.white": "White",
      "ed.all": "Put on every page", "ed.del": "Remove", "ed.resize": "Resize",
      "ed.itemImg": "Signature", "ed.itemText": "Text: {text}",
      "ed.leaveTitle": "Leave without keeping the changes?", "ed.leaveBody": "What you added on these pages since you opened them is let go.", "ed.leave": "Leave",
      "toast.allPages": "Put on {n} more pages", "toast.allPages.one": "Put on 1 more page",
      "sig.title": "Signature", "sig.pick": "Choose a signature, or make a new one.", "sig.new": "New signature",
      "sig.delete": "Delete this signature", "sig.saved": "Saved signature {n}", "sig.make": "Make a signature",
      "sig.draw": "Draw", "sig.type": "Type", "sig.photo": "Photo", "sig.how": "How",
      "sig.drawHint": "Sign in the box with your finger, a pen or the mouse.", "sig.pad": "Signature box", "sig.clearPad": "Start again",
      "sig.name": "Your name", "sig.photoHint": "A photo of your signature on white paper: the paper becomes see-through.",
      "sig.photoBtn": "Choose a photo", "sig.ink": "Ink", "sig.keep": "Keep it on this device for next time",
      "sig.local": "Saved signatures stay on this device only and are never synced.",
      "sig.empty": "Draw, type or choose a photo first.", "sig.photoBad": "No signature was found in that photo.",
      "opt.title": "Options", "opt.hint": "Page numbers, the watermark and the details go into every PDF you save or split.",
      "num.title": "Page numbers", "num.on": "Number the pages", "num.pos": "Where", "num.fmt": "Style", "num.start": "First number",
      "num.bc": "Bottom, centre", "num.br": "Bottom, right", "num.bl": "Bottom, left", "num.tc": "Top, centre", "num.tr": "Top, right",
      "num.n": "3", "num.nt": "3 / 12",
      "wm.title": "Watermark", "wm.on": "Write a watermark across every page", "wm.text": "Text", "wm.def": "COPY",
      "wm.op": "Strength", "wm.light": "Light", "wm.medium": "Medium", "wm.strong": "Strong",
      "doc.title": "Document details", "doc.name": "Title", "doc.author": "Author", "doc.hint": "Shown in the PDF's properties.",
      "cmp.label": "Make it smaller", "cmp.off": "No", "cmp.light": "A little (sharpest)", "cmp.medium": "Medium", "cmp.strong": "A lot (for email)",
      "cmp.hint": "Pages become pictures, so their own text can no longer be selected. Text read by Make it searchable is kept.",
      "busy.compress": "Making it smaller: page {i} of {n}…", "busy.font": "Loading the font…",
      "toast.smaller": "Saved: {a} → {b}", "toast.smallerFiles": "Saved in Files › {dir}: {a} → {b}",
      "toast.notSmaller": "It was already small, so it was saved as it was.",
      "err.font": "The font for the text could not be loaded.",
      "btn.scan": "Scan with the camera", "btn.scanIcon": "Scan with the camera",
      "btn.device": "Add from scanner",
      "dv.title": "Scan from a scanner",
      "dv.connecting": "Connecting to orOS Bridge…",
      "dv.looking": "Looking for scanners…",
      "dv.none": "No scanner was found. Check that it is switched on and connected, then look again.",
      "dv.nosane": "On Linux, orOS Bridge reaches scanners through SANE: install libsane1 and sane-airscan (and ipp-usb for USB printers), then look again.",
      "dv.nobridge": "orOS Bridge is not running on this computer. Start it, then try again.",
      "dv.old": "This orOS Bridge is too old for scanners. Update it to version 0.9.0 or newer.",
      "dv.pair": "Pair this browser with orOS Bridge once: it shows a 6-digit code on this computer. If you paired it for Studio, this is not asked.",
      "dv.showCode": "Show the code",
      "dv.code": "Code",
      "dv.pairGo": "Pair",
      "dv.badCode": "That code is not right. Try again, or show a new code.",
      "dv.scanner": "Scanner",
      "dv.source": "Paper",
      "dv.src.flatbed": "Glass",
      "dv.src.adf": "Feeder",
      "dv.src.adf-duplex": "Feeder, both sides",
      "dv.dpi": "Resolution",
      "dv.dpiN": "{n} dpi",
      "dv.mode": "Colour",
      "dv.m.color": "Colour",
      "dv.m.gray": "Grey",
      "dv.m.lineart": "Black and white",
      "dv.read": "Read the text after scanning",
      "dv.again": "Look again",
      "dv.scan": "Scan",
      "dv.cancel": "Cancel",
      "dv.page": "Scanning page {n}… {p}%",
      "dv.got": "{n} pages scanned.",
      "dv.got.one": "1 page scanned.",
      "dv.stopped": "Scanning stopped.",
      "dv.hint": "Each page lands below. Tap one to set its corners, look or turn. Pages already scanned stay when you scan again.",
      "dv.e.busy": "The scanner is busy. Wait for it, or close the other program that is using it.",
      "dv.e.nopaper": "There is no paper in the feeder.",
      "dv.e.jammed": "The paper is jammed. Clear it and scan again.",
      "dv.e.cover": "The scanner's cover is open.",
      "dv.e.denied": "This computer did not let orOS Bridge use the scanner.",
      "dv.e.gone": "The scanner is not answering. Check that it is on, then look again.",
      "dv.e.unsupported": "The scanner cannot scan with these settings. Choose others.",
      "dv.e.nosane": "On Linux, orOS Bridge reaches scanners through SANE: install libsane1 and sane-airscan (and ipp-usb for USB printers), then look again.",
      "dv.e.other": "The scan did not finish.",
      "sc.title": "Scan", "sc.done": "Add {n} pages", "sc.done.one": "Add 1 page", "sc.close": "Close the scanner",
      "sc.shoot": "Take the picture", "sc.photos": "Choose photos", "sc.auto": "Auto", "sc.autoHint": "Take the picture by itself when the page is held still",
      "sc.torchOn": "Turn the light on", "sc.torchOff": "Turn the light off",
      "sc.find": "Point the camera at a page.", "sc.hold": "Hold still…",
      "sc.denied": "The camera is not allowed here. You can still choose photos of your pages.",
      "sc.nocam": "No camera was found. You can still choose photos of your pages.",
      "sc.adjust": "Drag each corner onto a corner of the page.", "sc.whole": "Whole picture", "sc.retake": "Take again",
      "sc.next": "Next", "sc.corners": "Corners", "sc.keep": "Keep page", "sc.delete": "Delete this page",
      "sc.corner.0": "Top-left corner", "sc.corner.1": "Top-right corner", "sc.corner.2": "Bottom-right corner", "sc.corner.3": "Bottom-left corner",
      "sc.f.color": "Document", "sc.f.gray": "Grey", "sc.f.bw": "Black & white", "sc.f.photo": "Photo", "sc.filter": "Look",
      "sc.page": "Scanned page {n}", "sc.name": "Scan {n}.jpg", "sc.working": "Straightening the page…",
      "sc.leaveTitle": "Leave the scanner?", "sc.leaveBody": "The pages scanned so far are let go.", "sc.leave": "Leave",
      "sc.kept": "Page {n} kept", "sc.bad": "That picture could not be read.",
      "btn.read": "Read text", "card.txt": "text read", "btn.closeIt": "Close",
      "ocr.title": "Read the text",
      "ocr.hint": "The app reads the words on scanned pages and pictures, so the PDF you save can be searched and its text copied. Pages that already have text in the PDF are not read again.",
      "ocr.dl": "The first time, the text recognition engine (Tesseract, about 7 MB with Greek and English) is downloaded from orOS's own site; after that it works offline. Nothing leaves this device.",
      "ocr.extra": "{name} (with English and Greek)", "ocr.lang": "Language", "ocr.both": "Greek and English", "ocr.ell": "Greek", "ocr.eng": "English",
      "ocr.scope": "Pages", "ocr.all": "All {n} pages", "ocr.all.one": "The page", "ocr.sel": "The {n} selected pages", "ocr.sel.one": "The selected page",
      "ocr.go": "Read", "ocr.stop": "Stop",
      "ocr.load": "Loading the text recognition engine… {p}%", "ocr.page": "Reading page {i} of {n}… {p}%",
      "ocr.stopped": "Stopped: {n} pages were read.", "ocr.stopped.one": "Stopped: 1 page was read.",
      "ocr.err": "The text could not be read: the text recognition engine did not load.",
      "ocr.errSave": "The text could not be read, so the PDF is saved without it.",
      "ocr.notSaved": "Stopped, so nothing was saved.",
      "ocr.none": "No text was found on these pages.",
      "txt.title": "Text of the pages", "txt.page": "Page {n}", "txt.empty": "No text was found on this page.",
      "txt.copy": "Copy the text", "txt.send": "Send to an app", "txt.copied": "Text copied", "txt.noCopy": "The text could not be copied here.",
      "save.docs": "Also add it to the Archive", "toast.savedDocs": "Saved in Files › {dir}. It will be in Files › Archive.",
      "save.read": "Make it searchable", "save.readHint": "The text of scanned pages and pictures is read first and put under each page, so the PDF can be searched and copied.",
      "idx.title": "Search", "idx.hint": "PDFs you save into Files can be found in orOS search by their name and text. This list stays on this device: {n} documents.",
      "idx.hint.one": "PDFs you save into Files can be found in orOS search by their name and text. This list stays on this device: 1 document.",
      "idx.forget": "Forget them", "idx.forgot": "The list for search is empty now.",
      "ed.field": "Fields", "ed.fields": "Fields for the signer", "ed.itemField": "Field for the signer: {k}",
      "ed.req": "Must be filled", "ed.fieldHint": "The person you ask to sign fills this in. It is not drawn when you save the PDF yourself.",
      "fld.sig": "Signature", "fld.init": "Initials", "fld.name": "Name", "fld.date": "Date", "fld.text": "Text", "fld.check": "Tick",
      "btn.ask": "Ask to sign", "btn.requests": "Signature requests",
      "rq.title": "Ask someone to sign", "rq.doc": "Name of the document", "rq.to": "Their name", "rq.te": "Their email (optional)",
      "rq.by": "Your name", "rq.be": "Your email (optional, for their answer)", "rq.msg": "Message (optional)",
      "rq.days": "The link works for", "rq.day1": "1 day", "rq.day7": "7 days", "rq.day30": "30 days",
      "rq.lock": "Lock it with an access code", "rq.code": "Access code (at least 6 characters)",
      "rq.codeHint": "Tell them the code another way (by phone, in a message): then the link alone is not enough to sign.",
      "rq.autoField": "There is no place to sign yet, so a signature field goes at the bottom of the last page. To choose the places, open a page with the pen button › Fields.",
      "rq.fields": "Fields for them: {n}", "rq.fields.one": "Fields for them: 1",
      "rq.legal": "A simple electronic signature under the EU eIDAS rules. Where the law asks for a qualified signature (some contracts, public services), use a qualified provider.",
      "rq.send": "Send", "rq.needTo": "Type their name.", "rq.needBy": "Type your name.", "rq.badEmail": "That email does not look right.",
      "rq.shortCode": "The access code needs at least 6 characters.",
      "rq.making": "Making the PDF…", "rq.saving": "Keeping the original in Files…", "rq.sending": "Sending it encrypted…",
      "rq.err.full": "The orOS server is full right now. Try again later.", "rq.err.rate": "Too many links today. Try again tomorrow.",
      "rq.err.net": "Could not reach the orOS server. Check your connection and try again.",
      "rq.err.big": "This PDF is too big to send (at most 24 MB). Try Save › Make it smaller first.",
      "rq.err.bad": "The request could not be made.", "rq.noCrypto": "This browser cannot send signature requests.",
      "rq.noKeep": "The original could not be kept in Files. Keep this link valid until the answer comes: the signed copy is made from it.",
      "rq.linkH": "The link is ready", "rq.linkText": "Send this link to {to}. It works until {d}.",
      "rq.linkCode": "Tell {to} the access code another way.", "rq.link": "Link",
      "rq.copy": "Copy the link", "rq.copied": "Link copied", "rq.email": "Email it", "rq.share": "Share…", "rq.done": "Done",
      "rq.mailSubject": "Please sign: {n}",
      "rq.mailBody": "Hello {to},\n\nplease read and sign “{n}” here:\n{l}\n\nThe link works until {d}.\n\n{by}",
      "rq.remind": "Remind",
      "rq.remindSubject": "Reminder: please sign {n}",
      "rq.remindBody": "Hello {to},\n\na reminder: “{n}” is still waiting for your signature here:\n{l}\n\nThe link works until {d}.\n\n{by}",
      "rq.auto": "The answer comes back on its own.",
      "rq.listH": "Signature requests", "rq.none": "No signature requests yet. Add a PDF, then Ask to sign.",
      "rq.paste": "Got an answer? Paste its link here", "rq.take": "Add the answer", "rq.close": "Close",
      "rq.st.waiting": "Waiting · until {d}", "rq.st.signed": "Signed by {nm} · {d}", "rq.st.declined": "Declined by {nm} · {d}",
      "rq.st.revoked": "Taken back", "rq.st.expired": "Expired · {d}", "rq.toLine": "To {to}", "rq.why": "Reason: {why}",
      "rq.copyLink": "Copy link", "rq.revoke": "Take back", "rq.revokeSure": "Tap again to take it back", "rq.open": "Open",
      "rq.saveCopy": "Save a copy", "rq.remove": "Remove from the list", "rq.verify": "Check a signed PDF",
      "rq.v.signed": "This is the signed copy of “{n}”, signed by {nm} on {d}. Nothing in it has changed.",
      "rq.v.original": "This is the original of “{n}” that you sent to {to}.",
      "rq.v.none": "This PDF is not one of your signature requests, or it was changed after it was signed.",
      "rq.opening": "Opening the answer…", "rq.building": "Making the signed PDF…",
      "rq.gotSigned": "Signed by {nm}. Saved in Files › {dir}.", "rq.gotDeclined": "{nm} declined to sign.",
      "rq.gotNotSaved": "Signed by {nm}, but the PDF could not be saved into Files.",
      "rq.already": "This answer was already added.", "rq.badReply": "This is not an answer to a signature request, or it was cut short.",
      "rq.replyGone": "This answer is no longer on the orOS server (it stays 30 days). Ask the signer for their signed copy.",
      "rq.notMine": "This answer is for a request that is not in your list.",
      "rq.noOriginal": "The original PDF is no longer in Files, so the signed copy cannot be made here. Ask the signer for their copy.",
      "rq.revokeFail": "Could not take it back. Check your connection and try again.", "rq.someone": "the signer",
      "ed.who": "Signer {n}", "ed.whoLabel": "This field is for signer {n}. Tap for the next signer.",
      "rq.signers": "This document has places for {n} signers. Each one gets their own link, and the PDF signed by all of them is made here.",
      "rq.signer": "Signer {n}", "rq.needSig": "Signer {n} has no place to sign yet. In the editor add a Signature field and set it to Signer {n}.",
      "rq.linksText": "Send each person their own link. The links work until {d}.", "rq.linkFor": "Link for {to}",
      "rq.g.waiting": "Signed {k} of {n} · until {d}", "rq.g.signed": "Signed by everyone · {d}",
      "rq.p.waiting": "{to}: waiting", "rq.p.closed": "{to}: not signed", "rq.p.signed": "{to}: signed {d}", "rq.p.declined": "{to}: declined {d}",
      "rq.gotOne": "Signed by {nm} ({k} of {n}).", "rq.gotAll": "Signed by everyone. Saved in Files › {dir}.",
      "rq.makeAll": "Make the signed PDF",
      "rq.allFail": "The PDF signed by everyone could not be made here. Try again on the device that took the answers in.",
      "rq.v.all": "This is “{n}” signed by everyone ({nm}), finished on {d}. Nothing in it has changed."
    },
    el: {
      "app.name": "Σαρωτής & PDF",
      "app.sub": "Σάρωση, ένωση, διαχωρισμός, υπογραφή και τακτοποίηση σελίδων PDF",
      "btn.add": "Προσθήκη PDF ή εικόνων", "btn.addMore": "Προσθήκη κι άλλων", "btn.split": "Διαχωρισμός", "btn.save": "Αποθήκευση PDF",
      "btn.cancel": "Ακύρωση", "btn.undo": "Αναίρεση", "btn.redo": "Επανάληψη", "btn.addIcon": "Προσθήκη αρχείων",
      "btn.clear": "Καθαρισμός της λίστας", "btn.selAll": "Επιλογή όλων", "btn.selNone": "Καμία επιλογή",
      "btn.left": "Μετακίνηση νωρίτερα", "btn.right": "Μετακίνηση αργότερα", "btn.rotl": "Περιστροφή αριστερά", "btn.rotr": "Περιστροφή δεξιά",
      "btn.dup": "Διπλασιασμός", "btn.extract": "Αποθήκευση των επιλεγμένων σελίδων ως νέο PDF", "btn.del": "Διαγραφή",
      "btn.saveIt": "Αποθήκευση", "btn.splitIt": "Διαχωρισμός", "btn.done": "Εντάξει", "btn.clearIt": "Καθαρισμός",
      "drop.title": "Άφησε εδώ PDF ή εικόνες",
      "drop.hint": "Ένωσε PDF, χώρισέ τα, βγάλε σελίδες, άλλαξε τη σειρά τους ή γύρισέ τες, υπόγραψέ τα, αρίθμησε τις σελίδες, κάνε τα μικρότερα, διάβασε το κείμενο των σαρώσεων ώστε να βρίσκεται στην αναζήτηση, και φτιάξε PDF από εικόνες (JPEG, PNG, WebP, GIF, BMP, AVIF).",
      "drop.local": "Όλα γίνονται σε αυτή τη συσκευή. Τίποτα δεν ανεβαίνει και τα αρχεία σου δεν αλλάζουν ποτέ.",
      "drop.veil": "Άφησέ τα για προσθήκη",
      "pages.hint": "Πάτησε σελίδες για να τις επιλέξεις και μετά χρησιμοποίησε τα κουμπιά επάνω. Σύρε μια σελίδα για να τη μετακινήσεις. Η πένα σε μια σελίδα την υπογράφει, προσθέτει κείμενο ή σχεδιάζει πάνω της.",
      "info.pages": "{n} σελίδες", "info.pages.one": "1 σελίδα",
      "info.sel": "{n} σελίδες · {s} επιλεγμένες", "info.sel.one": "1 σελίδα · {s} επιλεγμένες",
      "foot.files": "{n} αρχεία · {size}", "foot.files.one": "1 αρχείο · {size}",
      "card": "Σελίδα {n}, από το {file}, σελίδα {p}", "card.img": "Σελίδα {n}, η εικόνα {file}",
      "card.rot": "γυρισμένη {deg}°", "card.sel": "επιλεγμένη",
      "pic.title": "Σελίδες εικόνων",
      "pic.hint": "Πώς μια εικόνα γίνεται σελίδα PDF. Οι σελίδες των PDF και οι σαρωμένες σελίδες μένουν όπως είναι.",
      "pic.size": "Μέγεθος σελίδας", "pic.a4": "A4", "pic.letter": "Letter", "pic.fit": "Το σχήμα της εικόνας",
      "pic.orient": "Προσανατολισμός", "pic.auto": "Όπως η εικόνα", "pic.portrait": "Κατακόρυφος", "pic.landscape": "Οριζόντιος",
      "pic.margin": "Περιθώριο", "pic.none": "Χωρίς", "pic.small": "Μικρό", "pic.normal": "Κανονικό",
      "save.title": "Αποθήκευση PDF", "save.extract": "Αποθήκευση των επιλεγμένων σελίδων",
      "save.name": "Όνομα αρχείου", "save.where": "Πού", "save.device": "Σε αυτή τη συσκευή",
      "save.files": "Στα Αρχεία › {dir}", "save.filesOff": "Τα Αρχεία δεν είναι διαθέσιμα εδώ.",
      "save.pages": "Στο PDF μπαίνουν {n} σελίδες.", "save.pages.one": "Στο PDF μπαίνει 1 σελίδα.",
      "split.title": "Διαχωρισμός σε πολλά PDF",
      "split.each": "Κάθε σελίδα χωριστά", "split.every": "Ανά", "split.everyN": "σελίδες",
      "split.ranges": "Εύρη σελίδων", "split.rangesHint": "Για παράδειγμα 1-3, 5, 8-",
      "split.out": "Τα PDF πάνε", "split.zip": "Σε ένα .zip σε αυτή τη συσκευή", "split.folder": "Σε φάκελο στα Αρχεία › {dir}",
      "split.preview": "{n} PDF: {list}", "split.preview.one": "1 PDF: {list}",
      "split.err.empty": "Γράψε τις σελίδες, για παράδειγμα 1-3, 5.",
      "split.err.syntax": "Το «{at}» δεν είναι σελίδα ή εύρος.",
      "split.err.range": "Το «{at}» είναι έξω από τις σελίδες 1 έως {n}.",
      "split.err.number": "Γράψε πόσες σελίδες μπαίνουν σε κάθε PDF.",
      "clear.title": "Καθαρισμός της λίστας;",
      "clear.body": "Όλες οι σελίδες βγαίνουν από τη λίστα. Τα αρχεία σου δεν αλλάζουν.",
      "busy.read": "Διάβασμα του {name}…", "busy.build": "Δημιουργία του PDF…", "busy.split": "Δημιουργία PDF {i} από {n}…",
      "busy.save": "Αποθήκευση…",
      "err.locked": "Το {name} είναι κλειδωμένο με κωδικό, οπότε οι σελίδες του δεν αντιγράφονται.",
      "err.bad": "Το {name} δεν διαβάστηκε: είναι κατεστραμμένο ή δεν είναι PDF.",
      "err.img": "Το {name} δεν διαβάζεται εδώ ως εικόνα.",
      "err.type": "Το {name} δεν είναι PDF ούτε εικόνα.",
      "err.big": "Το {name} είναι πολύ μεγάλο ({size}).",
      "err.full": "Η λίστα γέμισε ({n} σελίδες).",
      "err.build": "Το PDF δεν φτιάχτηκε.",
      "err.write": "Δεν αποθηκεύτηκε στα Αρχεία.",
      "err.read": "Το αρχείο δεν διαβάστηκε από τα Αρχεία.",
      "err.zip": "Το .zip δεν φτιάχτηκε.",
      "toast.added": "Προστέθηκαν {n} σελίδες", "toast.added.one": "Προστέθηκε 1 σελίδα",
      "toast.saved": "Αποθηκεύτηκε", "toast.savedFiles": "Αποθηκεύτηκε στα Αρχεία › {dir}",
      "toast.split": "Φτιάχτηκαν {n} PDF", "toast.undo": "Αναιρέθηκε", "toast.redo": "Επαναλήφθηκε",
      "toast.deleted": "Διαγράφηκαν {n} σελίδες", "toast.deleted.one": "Διαγράφηκε 1 σελίδα",
      "live.moved": "Μετακινήθηκε στη θέση {to}",
      "btn.options": "Επιλογές", "btn.edit": "Υπογραφή, κείμενο ή σχέδιο", "btn.use": "Χρήση", "btn.close": "Κλείσιμο χωρίς τις αλλαγές",
      "card.ov": "{n} προσθήκες", "card.ov.one": "1 προσθήκη",
      "ed.title": "Σελίδα {n} από {total}", "ed.prev": "Προηγούμενη σελίδα", "ed.next": "Επόμενη σελίδα",
      "ed.sig": "Υπογραφή", "ed.text": "Κείμενο", "ed.date": "Ημερομηνία",
      "ed.hint": "Πρόσθεσε υπογραφή, κείμενο, ημερομηνία, σχήμα, σχέδιο ή εικόνα και σύρε τα στη θέση τους. Σύρε τη γωνία τους για να αλλάξεις το μέγεθός τους.",
      "ed.shape": "Σχήμα", "ed.pen": "Πένα", "ed.marker": "Μαρκαδόρος", "ed.cover": "Κάλυψη", "ed.pic": "Εικόνα", "ed.shapes": "Σχήματα",
      "shape.rect": "Ορθογώνιο", "shape.ellipse": "Οβάλ", "shape.line": "Γραμμή", "shape.arrow": "Βέλος", "shape.check": "Τικ", "shape.cross": "Χι",
      "ed.width": "Πάχος γραμμής", "width.thin": "Λεπτή", "width.mid": "Μεσαία", "width.thick": "Χοντρή", "ed.fill": "Γέμισμα",
      "ed.unstroke": "Αναίρεση της τελευταίας γραμμής", "ed.start": "Αρχή της γραμμής", "ed.end": "Τέλος της γραμμής",
      "ed.drawHint": "Σχεδίασε πάνω στη σελίδα με το δάχτυλο, γραφίδα ή το ποντίκι. Πάτησε ξανά το κουμπί όταν τελειώσεις.",
      "ed.coverHint": "Η κάλυψη κρύβει μόνο ό,τι φαίνεται από κάτω: η σελίδα μένει ίδια μέσα στο PDF. Για να φύγει οριστικά, αποθήκευσε με «Μικρότερο αρχείο», σε έγγραφο που το κείμενό του δεν έχει διαβαστεί («Να γίνει αναζητήσιμο»).",
      "ed.itemPic": "Εικόνα", "ed.itemInk": "Σχέδιο", "ed.itemMark": "Επισήμανση", "ed.itemCover": "Κάλυψη",
      "err.pic": "Αυτή η εικόνα δεν διαβάστηκε.",
      "ed.newText": "Το κείμενό σου", "ed.textLabel": "Το κείμενο", "ed.color": "Χρώμα",
      "color.black": "Μαύρο", "color.blue": "Μπλε", "color.red": "Κόκκινο", "color.green": "Πράσινο", "color.yellow": "Κίτρινο", "color.white": "Λευκό",
      "ed.all": "Σε κάθε σελίδα", "ed.del": "Αφαίρεση", "ed.resize": "Αλλαγή μεγέθους",
      "ed.itemImg": "Υπογραφή", "ed.itemText": "Κείμενο: {text}",
      "ed.leaveTitle": "Έξοδος χωρίς τις αλλαγές;", "ed.leaveBody": "Ό,τι πρόσθεσες σε αυτές τις σελίδες από τη στιγμή που τις άνοιξες χάνεται.", "ed.leave": "Έξοδος",
      "toast.allPages": "Μπήκε σε {n} ακόμη σελίδες", "toast.allPages.one": "Μπήκε σε 1 ακόμη σελίδα",
      "sig.title": "Υπογραφή", "sig.pick": "Διάλεξε μια υπογραφή ή φτιάξε νέα.", "sig.new": "Νέα υπογραφή",
      "sig.delete": "Διαγραφή αυτής της υπογραφής", "sig.saved": "Αποθηκευμένη υπογραφή {n}", "sig.make": "Φτιάξε υπογραφή",
      "sig.draw": "Σχεδίασε", "sig.type": "Πληκτρολόγησε", "sig.photo": "Φωτογραφία", "sig.how": "Πώς",
      "sig.drawHint": "Υπόγραψε στο πλαίσιο με το δάχτυλο, γραφίδα ή το ποντίκι.", "sig.pad": "Πλαίσιο υπογραφής", "sig.clearPad": "Από την αρχή",
      "sig.name": "Το όνομά σου", "sig.photoHint": "Φωτογραφία της υπογραφής σου σε λευκό χαρτί: το χαρτί γίνεται διάφανο.",
      "sig.photoBtn": "Διάλεξε φωτογραφία", "sig.ink": "Μελάνι", "sig.keep": "Κράτησέ την σε αυτή τη συσκευή για την επόμενη φορά",
      "sig.local": "Οι αποθηκευμένες υπογραφές μένουν μόνο σε αυτή τη συσκευή και δεν συγχρονίζονται ποτέ.",
      "sig.empty": "Πρώτα σχεδίασε, γράψε ή διάλεξε φωτογραφία.", "sig.photoBad": "Δεν βρέθηκε υπογραφή σε αυτή τη φωτογραφία.",
      "opt.title": "Επιλογές", "opt.hint": "Η αρίθμηση, το υδατογράφημα και τα στοιχεία μπαίνουν σε κάθε PDF που αποθηκεύεις ή χωρίζεις.",
      "num.title": "Αρίθμηση σελίδων", "num.on": "Αρίθμησε τις σελίδες", "num.pos": "Πού", "num.fmt": "Μορφή", "num.start": "Πρώτος αριθμός",
      "num.bc": "Κάτω, στη μέση", "num.br": "Κάτω, δεξιά", "num.bl": "Κάτω, αριστερά", "num.tc": "Πάνω, στη μέση", "num.tr": "Πάνω, δεξιά",
      "num.n": "3", "num.nt": "3 / 12",
      "wm.title": "Υδατογράφημα", "wm.on": "Γράψε υδατογράφημα σε κάθε σελίδα", "wm.text": "Κείμενο", "wm.def": "ΑΝΤΙΓΡΑΦΟ",
      "wm.op": "Ένταση", "wm.light": "Αχνό", "wm.medium": "Μέτριο", "wm.strong": "Έντονο",
      "doc.title": "Στοιχεία εγγράφου", "doc.name": "Τίτλος", "doc.author": "Συγγραφέας", "doc.hint": "Φαίνονται στις ιδιότητες του PDF.",
      "cmp.label": "Μικρότερο αρχείο", "cmp.off": "Όχι", "cmp.light": "Λίγο (πιο καθαρό)", "cmp.medium": "Μέτρια", "cmp.strong": "Πολύ (για email)",
      "cmp.hint": "Οι σελίδες γίνονται εικόνες, οπότε το δικό τους κείμενο δεν επιλέγεται πια. Το κείμενο που διαβάστηκε με το «Να γίνει αναζητήσιμο» μένει.",
      "busy.compress": "Σμίκρυνση: σελίδα {i} από {n}…", "busy.font": "Φόρτωση της γραμματοσειράς…",
      "toast.smaller": "Αποθηκεύτηκε: {a} → {b}", "toast.smallerFiles": "Αποθηκεύτηκε στα Αρχεία › {dir}: {a} → {b}",
      "toast.notSmaller": "Ήταν ήδη μικρό, οπότε αποθηκεύτηκε όπως ήταν.",
      "err.font": "Η γραμματοσειρά για το κείμενο δεν φορτώθηκε.",
      "btn.scan": "Σάρωση με την κάμερα", "btn.scanIcon": "Σάρωση με την κάμερα",
      "btn.device": "Προσθήκη από σαρωτή",
      "dv.title": "Σάρωση από σαρωτή",
      "dv.connecting": "Σύνδεση με το orOS Bridge…",
      "dv.looking": "Αναζήτηση σαρωτών…",
      "dv.none": "Δεν βρέθηκε σαρωτής. Έλεγξε ότι είναι αναμμένος και συνδεδεμένος και ψάξε ξανά.",
      "dv.nosane": "Στο Linux το orOS Bridge φτάνει στους σαρωτές μέσω SANE: εγκατάστησε τα libsane1 και sane-airscan (και το ipp-usb για εκτυπωτές USB) και ψάξε ξανά.",
      "dv.nobridge": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή. Άνοιξέ το και δοκίμασε ξανά.",
      "dv.old": "Αυτό το orOS Bridge είναι πολύ παλιό για σαρωτές. Ενημέρωσέ το στην έκδοση 0.9.0 ή νεότερη.",
      "dv.pair": "Σύνδεσε μία φορά αυτόν τον browser με το orOS Bridge: δείχνει έναν εξαψήφιο κωδικό σε αυτόν τον υπολογιστή. Αν το έχεις συνδέσει για το Studio, δεν ζητείται.",
      "dv.showCode": "Δείξε τον κωδικό",
      "dv.code": "Κωδικός",
      "dv.pairGo": "Σύνδεση",
      "dv.badCode": "Ο κωδικός δεν είναι σωστός. Δοκίμασε ξανά ή ζήτα νέο κωδικό.",
      "dv.scanner": "Σαρωτής",
      "dv.source": "Χαρτί",
      "dv.src.flatbed": "Τζάμι",
      "dv.src.adf": "Τροφοδότης",
      "dv.src.adf-duplex": "Τροφοδότης, δύο όψεις",
      "dv.dpi": "Ανάλυση",
      "dv.dpiN": "{n} dpi",
      "dv.mode": "Χρώμα",
      "dv.m.color": "Έγχρωμο",
      "dv.m.gray": "Γκρι",
      "dv.m.lineart": "Ασπρόμαυρο",
      "dv.read": "Ανάγνωση του κειμένου μετά τη σάρωση",
      "dv.again": "Ψάξε ξανά",
      "dv.scan": "Σάρωση",
      "dv.cancel": "Ακύρωση",
      "dv.page": "Σάρωση σελίδας {n}… {p}%",
      "dv.got": "Σαρώθηκαν {n} σελίδες.",
      "dv.got.one": "Σαρώθηκε 1 σελίδα.",
      "dv.stopped": "Η σάρωση σταμάτησε.",
      "dv.hint": "Κάθε σελίδα μπαίνει από κάτω. Πάτησε μία για τις γωνίες, την εμφάνιση ή το γύρισμα. Οι σελίδες που σαρώθηκαν μένουν όταν σαρώνεις ξανά.",
      "dv.e.busy": "Ο σαρωτής είναι απασχολημένος. Περίμενε ή κλείσε το άλλο πρόγραμμα που τον χρησιμοποιεί.",
      "dv.e.nopaper": "Δεν υπάρχει χαρτί στον τροφοδότη.",
      "dv.e.jammed": "Το χαρτί μπλόκαρε. Βγάλ' το και σάρωσε ξανά.",
      "dv.e.cover": "Το καπάκι του σαρωτή είναι ανοιχτό.",
      "dv.e.denied": "Ο υπολογιστής δεν επέτρεψε στο orOS Bridge να χρησιμοποιήσει τον σαρωτή.",
      "dv.e.gone": "Ο σαρωτής δεν απαντά. Έλεγξε ότι είναι αναμμένος και ψάξε ξανά.",
      "dv.e.unsupported": "Ο σαρωτής δεν σαρώνει με αυτές τις ρυθμίσεις. Διάλεξε άλλες.",
      "dv.e.nosane": "Στο Linux το orOS Bridge φτάνει στους σαρωτές μέσω SANE: εγκατάστησε τα libsane1 και sane-airscan (και το ipp-usb για εκτυπωτές USB) και ψάξε ξανά.",
      "dv.e.other": "Η σάρωση δεν ολοκληρώθηκε.",
      "sc.title": "Σάρωση", "sc.done": "Προσθήκη {n} σελίδων", "sc.done.one": "Προσθήκη 1 σελίδας", "sc.close": "Κλείσιμο του σαρωτή",
      "sc.shoot": "Λήψη φωτογραφίας", "sc.photos": "Διάλεξε φωτογραφίες", "sc.auto": "Αυτόματα", "sc.autoHint": "Η φωτογραφία τραβιέται μόνη της όταν η σελίδα μένει ακίνητη",
      "sc.torchOn": "Άναψε το φως", "sc.torchOff": "Σβήσε το φως",
      "sc.find": "Στρέψε την κάμερα σε μια σελίδα.", "sc.hold": "Μείνε ακίνητος…",
      "sc.denied": "Η κάμερα δεν επιτρέπεται εδώ. Μπορείς ακόμη να διαλέξεις φωτογραφίες των σελίδων σου.",
      "sc.nocam": "Δεν βρέθηκε κάμερα. Μπορείς ακόμη να διαλέξεις φωτογραφίες των σελίδων σου.",
      "sc.adjust": "Σύρε κάθε γωνία πάνω σε μια γωνία της σελίδας.", "sc.whole": "Όλη η εικόνα", "sc.retake": "Ξανά λήψη",
      "sc.next": "Επόμενο", "sc.corners": "Γωνίες", "sc.keep": "Κράτα τη σελίδα", "sc.delete": "Διαγραφή αυτής της σελίδας",
      "sc.corner.0": "Πάνω αριστερή γωνία", "sc.corner.1": "Πάνω δεξιά γωνία", "sc.corner.2": "Κάτω δεξιά γωνία", "sc.corner.3": "Κάτω αριστερή γωνία",
      "sc.f.color": "Έγγραφο", "sc.f.gray": "Γκρι", "sc.f.bw": "Ασπρόμαυρο", "sc.f.photo": "Φωτογραφία", "sc.filter": "Εμφάνιση",
      "sc.page": "Σαρωμένη σελίδα {n}", "sc.name": "Σάρωση {n}.jpg", "sc.working": "Ίσιωμα της σελίδας…",
      "sc.leaveTitle": "Έξοδος από τον σαρωτή;", "sc.leaveBody": "Οι σελίδες που σάρωσες ως τώρα χάνονται.", "sc.leave": "Έξοδος",
      "sc.kept": "Κρατήθηκε η σελίδα {n}", "sc.bad": "Αυτή η εικόνα δεν διαβάστηκε.",
      "btn.read": "Ανάγνωση κειμένου", "card.txt": "το κείμενο διαβάστηκε", "btn.closeIt": "Κλείσιμο",
      "ocr.title": "Ανάγνωση του κειμένου",
      "ocr.hint": "Η εφαρμογή διαβάζει τις λέξεις στις σαρωμένες σελίδες και τις εικόνες, ώστε στο PDF που αποθηκεύεις να γίνεται αναζήτηση και να αντιγράφεται το κείμενό του. Οι σελίδες που έχουν ήδη κείμενο στο PDF δεν διαβάζονται ξανά.",
      "ocr.dl": "Την πρώτη φορά η μηχανή αναγνώρισης κειμένου (Tesseract, περίπου 7 MB με ελληνικά και αγγλικά) κατεβαίνει από τον δικό ιστότοπο του orOS· μετά δουλεύει και χωρίς σύνδεση. Τίποτα δεν φεύγει από αυτή τη συσκευή.",
      "ocr.extra": "{name} (με αγγλικά και ελληνικά)", "ocr.lang": "Γλώσσα", "ocr.both": "Ελληνικά και αγγλικά", "ocr.ell": "Ελληνικά", "ocr.eng": "Αγγλικά",
      "ocr.scope": "Σελίδες", "ocr.all": "Και οι {n} σελίδες", "ocr.all.one": "Η σελίδα", "ocr.sel": "Οι {n} επιλεγμένες σελίδες", "ocr.sel.one": "Η επιλεγμένη σελίδα",
      "ocr.go": "Ανάγνωση", "ocr.stop": "Διακοπή",
      "ocr.load": "Φόρτωση της μηχανής αναγνώρισης κειμένου… {p}%", "ocr.page": "Ανάγνωση σελίδας {i} από {n}… {p}%",
      "ocr.stopped": "Διακόπηκε: διαβάστηκαν {n} σελίδες.", "ocr.stopped.one": "Διακόπηκε: διαβάστηκε 1 σελίδα.",
      "ocr.err": "Το κείμενο δεν διαβάστηκε: η μηχανή αναγνώρισης κειμένου δεν φόρτωσε.",
      "ocr.errSave": "Το κείμενο δεν διαβάστηκε, οπότε το PDF αποθηκεύεται χωρίς αυτό.",
      "ocr.notSaved": "Διακόπηκε, οπότε δεν αποθηκεύτηκε τίποτα.",
      "ocr.none": "Δεν βρέθηκε κείμενο σε αυτές τις σελίδες.",
      "txt.title": "Το κείμενο των σελίδων", "txt.page": "Σελίδα {n}", "txt.empty": "Δεν βρέθηκε κείμενο σε αυτή τη σελίδα.",
      "txt.copy": "Αντιγραφή του κειμένου", "txt.send": "Αποστολή σε εφαρμογή", "txt.copied": "Το κείμενο αντιγράφηκε", "txt.noCopy": "Το κείμενο δεν αντιγράφηκε εδώ.",
      "save.docs": "Προσθήκη και στην Αρχειοθήκη", "toast.savedDocs": "Αποθηκεύτηκε στα Αρχεία › {dir}. Θα το βρεις στα Αρχεία › Αρχειοθήκη.",
      "save.read": "Να γίνει αναζητήσιμο", "save.readHint": "Το κείμενο των σαρωμένων σελίδων και των εικόνων διαβάζεται πρώτα και μπαίνει κάτω από κάθε σελίδα, ώστε στο PDF να γίνεται αναζήτηση και αντιγραφή.",
      "idx.title": "Αναζήτηση", "idx.hint": "Τα PDF που αποθηκεύεις στα Αρχεία βρίσκονται στην αναζήτηση του orOS με το όνομα και το κείμενό τους. Η λίστα μένει σε αυτή τη συσκευή: {n} έγγραφα.",
      "idx.hint.one": "Τα PDF που αποθηκεύεις στα Αρχεία βρίσκονται στην αναζήτηση του orOS με το όνομα και το κείμενό τους. Η λίστα μένει σε αυτή τη συσκευή: 1 έγγραφο.",
      "idx.forget": "Ξέχασέ τα", "idx.forgot": "Η λίστα για την αναζήτηση άδειασε.",
      "ed.field": "Πεδία", "ed.fields": "Πεδία για τον υπογράφοντα", "ed.itemField": "Πεδίο για τον υπογράφοντα: {k}",
      "ed.req": "Υποχρεωτικό", "ed.fieldHint": "Το συμπληρώνει όποιος ζητήσεις να υπογράψει. Δεν σχεδιάζεται όταν αποθηκεύεις εσύ το PDF.",
      "fld.sig": "Υπογραφή", "fld.init": "Μονογραφή", "fld.name": "Όνομα", "fld.date": "Ημερομηνία", "fld.text": "Κείμενο", "fld.check": "Τικ",
      "btn.ask": "Ζήτα υπογραφή", "btn.requests": "Αιτήσεις υπογραφής",
      "rq.title": "Ζήτα από κάποιον να υπογράψει", "rq.doc": "Όνομα του εγγράφου", "rq.to": "Το όνομά του/της", "rq.te": "Το email του/της (προαιρετικό)",
      "rq.by": "Το όνομά σου", "rq.be": "Το email σου (προαιρετικό, για την απάντηση)", "rq.msg": "Μήνυμα (προαιρετικό)",
      "rq.days": "Ο σύνδεσμος ισχύει για", "rq.day1": "1 ημέρα", "rq.day7": "7 ημέρες", "rq.day30": "30 ημέρες",
      "rq.lock": "Κλείδωμα με κωδικό πρόσβασης", "rq.code": "Κωδικός πρόσβασης (τουλάχιστον 6 χαρακτήρες)",
      "rq.codeHint": "Πες του/της τον κωδικό με άλλο τρόπο (στο τηλέφωνο, σε μήνυμα): έτσι ο σύνδεσμος μόνος του δεν φτάνει για υπογραφή.",
      "rq.autoField": "Δεν υπάρχει ακόμη θέση υπογραφής, οπότε μπαίνει ένα πεδίο υπογραφής στο κάτω μέρος της τελευταίας σελίδας. Για να διαλέξεις τις θέσεις, άνοιξε μια σελίδα με το μολύβι › Πεδία.",
      "rq.fields": "Πεδία για συμπλήρωση: {n}", "rq.fields.one": "Πεδία για συμπλήρωση: 1",
      "rq.legal": "Απλή ηλεκτρονική υπογραφή κατά τους κανόνες eIDAS της ΕΕ. Όπου ο νόμος ζητά εγκεκριμένη υπογραφή (ορισμένα συμβόλαια, δημόσιες υπηρεσίες), χρησιμοποίησε εγκεκριμένο πάροχο.",
      "rq.send": "Αποστολή", "rq.needTo": "Γράψε το όνομά του/της.", "rq.needBy": "Γράψε το όνομά σου.", "rq.badEmail": "Αυτό το email δεν φαίνεται σωστό.",
      "rq.shortCode": "Ο κωδικός πρόσβασης θέλει τουλάχιστον 6 χαρακτήρες.",
      "rq.making": "Φτιάχνεται το PDF…", "rq.saving": "Κρατιέται το πρωτότυπο στα Αρχεία…", "rq.sending": "Στέλνεται κρυπτογραφημένο…",
      "rq.err.full": "Ο server του orOS είναι γεμάτος αυτή τη στιγμή. Δοκίμασε αργότερα.", "rq.err.rate": "Πάρα πολλοί σύνδεσμοι σήμερα. Δοκίμασε αύριο.",
      "rq.err.net": "Δεν βρέθηκε ο server του orOS. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.",
      "rq.err.big": "Το PDF είναι πολύ μεγάλο για αποστολή (έως 24 MB). Δοκίμασε πρώτα Αποθήκευση › Μικρότερο αρχείο.",
      "rq.err.bad": "Το αίτημα δεν μπόρεσε να φτιαχτεί.", "rq.noCrypto": "Αυτός ο browser δεν μπορεί να στείλει αιτήματα υπογραφής.",
      "rq.noKeep": "Το πρωτότυπο δεν κρατήθηκε στα Αρχεία. Άφησε τον σύνδεσμο σε ισχύ μέχρι να έρθει η απάντηση: από αυτόν φτιάχνεται το υπογεγραμμένο αντίγραφο.",
      "rq.linkH": "Ο σύνδεσμος είναι έτοιμος", "rq.linkText": "Στείλε αυτόν τον σύνδεσμο στον/στην {to}. Ισχύει έως {d}.",
      "rq.linkCode": "Πες στον/στην {to} τον κωδικό πρόσβασης με άλλο τρόπο.", "rq.link": "Σύνδεσμος",
      "rq.copy": "Αντιγραφή του συνδέσμου", "rq.copied": "Ο σύνδεσμος αντιγράφηκε", "rq.email": "Με email", "rq.share": "Κοινοποίηση…", "rq.done": "Τέλος",
      "rq.mailSubject": "Για υπογραφή: {n}",
      "rq.mailBody": "Καλησπέρα {to},\n\nδιάβασε και υπόγραψε το «{n}» εδώ:\n{l}\n\nΟ σύνδεσμος ισχύει έως {d}.\n\n{by}",
      "rq.remind": "Υπενθύμιση",
      "rq.remindSubject": "Υπενθύμιση: υπόγραψε το {n}",
      "rq.remindBody": "Καλησπέρα {to},\n\nμια υπενθύμιση: το «{n}» περιμένει ακόμη την υπογραφή σου εδώ:\n{l}\n\nΟ σύνδεσμος ισχύει έως {d}.\n\n{by}",
      "rq.auto": "Η απάντηση θα έρθει μόνη της.",
      "rq.listH": "Αιτήσεις υπογραφής", "rq.none": "Δεν υπάρχουν ακόμη αιτήσεις υπογραφής. Πρόσθεσε ένα PDF και πάτησε Ζήτα υπογραφή.",
      "rq.paste": "Ήρθε απάντηση; Επικόλλησε εδώ τον σύνδεσμό της", "rq.take": "Πρόσθεσε την απάντηση", "rq.close": "Κλείσιμο",
      "rq.st.waiting": "Σε αναμονή · έως {d}", "rq.st.signed": "Υπέγραψε ο/η {nm} · {d}", "rq.st.declined": "Αρνήθηκε ο/η {nm} · {d}",
      "rq.st.revoked": "Πάρθηκε πίσω", "rq.st.expired": "Έληξε · {d}", "rq.toLine": "Προς {to}", "rq.why": "Αιτία: {why}",
      "rq.copyLink": "Αντιγραφή συνδέσμου", "rq.revoke": "Πάρ' το πίσω", "rq.revokeSure": "Πάτα ξανά για να το πάρεις πίσω", "rq.open": "Άνοιγμα",
      "rq.saveCopy": "Αποθήκευση αντιγράφου", "rq.remove": "Αφαίρεση από τη λίστα", "rq.verify": "Έλεγχος υπογεγραμμένου PDF",
      "rq.v.signed": "Αυτό είναι το υπογεγραμμένο αντίγραφο του «{n}», που υπέγραψε ο/η {nm} στις {d}. Δεν έχει αλλάξει τίποτα.",
      "rq.v.original": "Αυτό είναι το πρωτότυπο του «{n}» που έστειλες στον/στην {to}.",
      "rq.v.none": "Αυτό το PDF δεν είναι από τις αιτήσεις υπογραφής σου ή άλλαξε μετά την υπογραφή.",
      "rq.opening": "Ανοίγει η απάντηση…", "rq.building": "Φτιάχνεται το υπογεγραμμένο PDF…",
      "rq.gotSigned": "Υπέγραψε ο/η {nm}. Αποθηκεύτηκε στα Αρχεία › {dir}.", "rq.gotDeclined": "Ο/Η {nm} αρνήθηκε να υπογράψει.",
      "rq.gotNotSaved": "Υπέγραψε ο/η {nm}, αλλά το PDF δεν αποθηκεύτηκε στα Αρχεία.",
      "rq.already": "Αυτή η απάντηση έχει ήδη προστεθεί.", "rq.badReply": "Αυτό δεν είναι απάντηση σε αίτημα υπογραφής ή κόπηκε.",
      "rq.replyGone": "Η απάντηση δεν βρίσκεται πια στον server του orOS (μένει 30 ημέρες). Ζήτα από τον υπογράφοντα το αντίγραφό του.",
      "rq.notMine": "Αυτή η απάντηση είναι για αίτημα που δεν υπάρχει στη λίστα σου.",
      "rq.noOriginal": "Το πρωτότυπο PDF δεν υπάρχει πια στα Αρχεία, οπότε το υπογεγραμμένο αντίγραφο δεν μπορεί να φτιαχτεί εδώ. Ζήτα από τον υπογράφοντα το δικό του.",
      "rq.revokeFail": "Δεν πάρθηκε πίσω. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.", "rq.someone": "τον υπογράφοντα",
      "ed.who": "Υπογράφων {n}", "ed.whoLabel": "Αυτό το πεδίο είναι για τον/την υπογράφοντα {n}. Πάτα για τον επόμενο.",
      "rq.signers": "Αυτό το έγγραφο έχει θέσεις για {n} υπογράφοντες. Ο καθένας παίρνει δικό του σύνδεσμο, και το PDF με όλες τις υπογραφές φτιάχνεται εδώ.",
      "rq.signer": "Υπογράφων {n}", "rq.needSig": "Ο/Η υπογράφων {n} δεν έχει ακόμη θέση υπογραφής. Στον επεξεργαστή πρόσθεσε πεδίο Υπογραφή και όρισέ το στον/στην Υπογράφοντα {n}.",
      "rq.linksText": "Στείλε στον καθένα τον δικό του σύνδεσμο. Οι σύνδεσμοι ισχύουν έως {d}.", "rq.linkFor": "Σύνδεσμος για {to}",
      "rq.g.waiting": "Υπέγραψαν {k} από {n} · έως {d}", "rq.g.signed": "Υπέγραψαν όλοι · {d}",
      "rq.p.waiting": "{to}: σε αναμονή", "rq.p.closed": "{to}: δεν υπέγραψε", "rq.p.signed": "{to}: υπέγραψε {d}", "rq.p.declined": "{to}: αρνήθηκε {d}",
      "rq.gotOne": "Υπέγραψε ο/η {nm} ({k} από {n}).", "rq.gotAll": "Υπέγραψαν όλοι. Αποθηκεύτηκε στα Αρχεία › {dir}.",
      "rq.makeAll": "Φτιάξε το υπογεγραμμένο PDF",
      "rq.allFail": "Το PDF με όλες τις υπογραφές δεν μπόρεσε να φτιαχτεί εδώ. Δοκίμασε ξανά στη συσκευή που πήρε τις απαντήσεις.",
      "rq.v.all": "Αυτό είναι το «{n}» υπογεγραμμένο από όλους ({nm}), ολοκληρώθηκε στις {d}. Δεν έχει αλλάξει τίποτα."
    }
  };

  if (window.orosI18n) window.orosI18n.table(STRINGS, "scanpdf", LANG);
  var LOC = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");

  function t(key, params) {
    var p = STRINGS[LANG] || STRINGS.en;
    var s = p[key] !== undefined ? p[key] : (STRINGS.en[key] !== undefined ? STRINGS.en[key] : key);
    if (params) {
      Object.keys(params).forEach(function (k) {
        s = s.split("{" + k + "}").join(String(params[k]));
      });
    }
    return s;
  }
  // Singular / plural pair: "<key>.one" for 1, "<key>" otherwise.
  function tn(key, n, params) {
    var p = params || {};
    p.n = n;
    return t(n === 1 && (STRINGS.en[key + ".one"] !== undefined) ? key + ".one" : key, p);
  }

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function setLabel(b, label) { b.setAttribute("aria-label", label); b.title = label; }

  function parentWin() {
    try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; }
  }
  function dialogHost() {
    try { if (window.orosDialog) return window.orosDialog; } catch (e) {}
    try { var p = parentWin(); return p && p.orosDialog ? p.orosDialog : null; } catch (e) { return null; }
  }
  function fsApi() {
    try {
      var p = parentWin(), fs = p ? p.orosFS : null;
      return fs && typeof fs.writeBlob === "function" && typeof fs.readBlob === "function" &&
             typeof fs.stat === "function" ? fs : null;
    } catch (e) { return null; }
  }
  function codeErr(code) { var e = new Error(code); e.code = code; return e; }

  var SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var ICON = {
    undo: SVG + '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>',
    redo: SVG + '<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></svg>',
    plus: SVG + '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    clear: SVG + '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    all: SVG + '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    left: SVG + '<polyline points="15 18 9 12 15 6"/></svg>',
    right: SVG + '<polyline points="9 18 15 12 9 6"/></svg>',
    rotl: SVG + '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
    rotr: SVG + '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
    dup: SVG + '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    extract: SVG + '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>',
    del: SVG + '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    check: SVG + '<polyline points="20 6 9 17 4 12"/></svg>',
    pen: SVG + '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    text: SVG + '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>',
    date: SVG + '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    sig: SVG + '<path d="M3 17c3-1 4-9 6-9s1 7 3 7 2-4 4-4 1 3 3 3"/><line x1="3" y1="21" x2="21" y2="21"/></svg>',
    close: SVG + '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    camera: SVG + '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    image: SVG + '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    torch: SVG + '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>',
    shape: SVG + '<rect x="3" y="11" width="10" height="10" rx="1"/><circle cx="16" cy="8" r="5"/></svg>',
    marker: SVG + '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>',
    cover: SVG + '<rect x="3" y="8" width="18" height="8" rx="1" fill="currentColor" fill-opacity="0.25"/><line x1="6" y1="4" x2="18" y2="4"/><line x1="6" y1="20" x2="18" y2="20"/></svg>',
    rect: SVG + '<rect x="3" y="6" width="18" height="12" rx="1"/></svg>',
    ellipse: SVG + '<ellipse cx="12" cy="12" rx="9" ry="6.5"/></svg>',
    line: SVG + '<line x1="4" y1="20" x2="20" y2="4"/></svg>',
    arrow: SVG + '<line x1="4" y1="20" x2="19" y2="5"/><polyline points="10 5 19 5 19 14"/></svg>',
    tick: SVG + '<polyline points="4 13 9 18 20 6"/></svg>',
    field: SVG + '<rect x="3" y="7" width="18" height="10" rx="1" stroke-dasharray="3 2.5"/><path d="M7 14c1.5 0 2-3 3-3s.5 3 2 3 1.5-2 2.5-2"/></svg>',
    sign: SVG + '<path d="M3 17c2.5 0 3.5-6 6-6s1 5 3 5 2.5-3 4-3 2 2 5 2"/><line x1="3" y1="21" x2="21" y2="21"/></svg>',
    cross: SVG + '<line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>',
    fill: SVG + '<path d="M19 11 11 3 3 11l8 8z" fill="currentColor" fill-opacity="0.3"/><path d="M20 15s2 2.5 2 4a2 2 0 0 1-4 0c0-1.5 2-4 2-4z"/></svg>',
    copy: SVG + '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>'
  };

  // BOOT MARKER
  (function () {
    document.documentElement.lang = LANG;
    console.log("scanpdf.js v" + (SCRIPT_V || "?") + " boot");
  })();

  // ---------- 2. Prefs ----------
  var prefs = C.readPrefs(null);
  // Page numbers, watermark, title, author: for this session only.
  var docOpts = C.readDocOpts(null);
  function loadPrefs() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(C.PREFS_KEY) || "null"); } catch (e) {}
    prefs = C.readPrefs(raw);
  }
  function savePrefs() {
    try { localStorage.setItem(C.PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  // ---------- 3. Sources: adding PDFs and pictures ----------
  // source: { id, name, size, kind "pdf"|"image", hue, bytes (pdf),
  //   doc (pdf-lib document), pages (count), img { bytes, type, w, h } }
  var sources = {};
  var srcOrder = [];
  var pages = [];
  var sel = {};
  var hist = C.history();
  var lastClicked = null;
  var nextSrc = 1, nextKey = 1;
  var adding = Promise.resolve();
  function mkKey() { return "p" + (nextKey++); }

  function readBytes(blob) {
    return blob.arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }

  // Queue: files are read one after the other, in the order given.
  function addBlobs(list) {
    list = (list || []).filter(function (it) { return it && it.blob && it.name; });
    if (!list.length) return adding;
    adding = adding.then(function () {
      toastShown = false;
      var added = 0, before = pages.length, recorded = false;
      return list.reduce(function (c, it) {
        return c.then(function () {
          if (pages.length >= C.MAX_PAGES) return;
          return readOne(it).then(function (src) {
            if (!src) return;
            if (!recorded) { C.record(hist, pages); recorded = true; }
            var room = C.MAX_PAGES - pages.length;
            var n = src.kind === "pdf" ? Math.min(src.pages, room) : 1;
            sources[src.id] = src;
            srcOrder.push(src.id);
            pages = pages.concat(C.pagesOf(src.id, n, mkKey));
            added += n;
            if (n < (src.pages || 1)) showToast(t("err.full", { n: C.MAX_PAGES }));
            renderAll();
          });
        });
      }, Promise.resolve()).then(function () {
        hideBusy();
        if (added && pages.length > before) {
          say(tn("toast.added", added));
          if (!toastShown) showToast(tn("toast.added", added));
        }
        toastShown = false;
      });
    });
    return adding;
  }

  function readOne(it) {
    var name = String(it.name), blob = it.blob, kind = C.kindOf(name, blob.type);
    if (!kind) { errToast("err.type", name); return Promise.resolve(null); }
    if (blob.size > C.MAX_FILE) { errToast("err.big", name, C.sizeLabel(blob.size, LANG)); return Promise.resolve(null); }
    showBusy(t("busy.read", { name: name }));
    return readBytes(blob).then(function (bytes) {
      var real = C.sniff(bytes);
      if (real === "pdf") return readPdf(name, blob.size, bytes);
      if (kind === "pdf") { errToast("err.bad", name); return null; }
      return readImage(name, blob, bytes, real).then(function (src) {
        if (src && it.scan) src.scan = true;
        return src;
      });
    }).then(null, function () { errToast(kind === "pdf" ? "err.bad" : "err.img", name); return null; });
  }

  function newSource(name, size, kind) {
    var id = "s" + (nextSrc++);
    return { id: id, name: name, size: size, kind: kind, hue: (srcOrder.length * 67 + 30) % 360 };
  }

  function readPdf(name, size, bytes) {
    return OPS.load(window.PDFLib, bytes).then(function (res) {
      if (res.err) { errToast(res.err === "locked" ? "err.locked" : "err.bad", name); return null; }
      var src = newSource(name, size, "pdf");
      src.bytes = bytes;
      src.doc = res.doc;
      src.pages = res.pages;
      return src;
    });
  }

  // A JPEG that stands upright and a PNG go into the PDF as they are;
  // any other picture (WebP, GIF, BMP, AVIF, a sideways phone photo)
  // is drawn upright on a canvas first: PNG when it has see-through
  // parts, else JPEG.
  var MAX_SIDE = 8000;
  function readImage(name, blob, bytes, real) {
    if (typeof createImageBitmap !== "function") return Promise.reject(codeErr("img"));
    return createImageBitmap(blob).then(function (bmp) {
      var src = newSource(name, blob.size, "image");
      var asIs = (real === "jpeg" && C.exifOrientation(bytes) === 1) || real === "png";
      if (asIs) {
        src.img = { bytes: bytes, type: real === "png" ? "png" : "jpg", w: bmp.width, h: bmp.height };
        src.thumb = thumbOf(bmp);
        return src;
      }
      var s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      var w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      var ctx = cv.getContext("2d");
      ctx.drawImage(bmp, 0, 0, w, h);
      var alpha = real !== "jpeg" && hasAlpha(ctx, w, h);
      return new Promise(function (res, rej) {
        cv.toBlob(function (b) { b ? res(b) : rej(codeErr("img")); }, alpha ? "image/png" : "image/jpeg", 0.92);
      }).then(readBytes).then(function (out) {
        src.img = { bytes: out, type: alpha ? "png" : "jpg", w: w, h: h };
        src.thumb = thumbOf(bmp);
        return src;
      });
    });
  }
  // A small copy for the card; the full bitmap is let go.
  function thumbOf(bmp) {
    var s = Math.min(1, 400 / Math.max(bmp.width, bmp.height));
    var cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(bmp.width * s)); cv.height = Math.max(1, Math.round(bmp.height * s));
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    try { bmp.close(); } catch (e) {}
    return cv;
  }
  // Any see-through pixel? Checked on a small copy, so it stays quick.
  function hasAlpha(ctx, w, h) {
    try {
      var sw = Math.min(w, 256), sh = Math.min(h, 256);
      var c2 = document.createElement("canvas");
      c2.width = sw; c2.height = sh;
      var x = c2.getContext("2d");
      x.drawImage(ctx.canvas, 0, 0, sw, sh);
      var d = x.getImageData(0, 0, sw, sh).data;
      for (var i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
    } catch (e) {}
    return false;
  }

  function addFiles(files) {
    addBlobs([].slice.call(files || []).map(function (f) { return { name: f.name, blob: f }; }));
  }
  // Disk paths from Files: read one at a time.
  function addPaths(paths) {
    var fs = fsApi();
    if (!fs || !paths.length) return;
    // Read in order, then one addBlobs call: addBlobs queues on `adding`
    // itself, so calling it from inside an `adding` step waited on its
    // own step and nothing was ever added (fix with BR-SEND-12).
    var list = [];
    paths.reduce(function (c, p) {
      return c.then(function () {
        return fs.readBlob(p).then(function (b) {
          list.push({ name: p.slice(p.lastIndexOf("/") + 1), blob: b });
        }, function () { showToast(t("err.read")); });
      });
    }, Promise.resolve()).then(function () { if (list.length) addBlobs(list); });
  }

  function pickFiles() {
    var acc = C.PDF_EXT.concat(C.IMAGE_EXT).join(",") + ",application/pdf,image/*";
    var dlg = dialogHost();
    if (dlg && typeof dlg.openFiles === "function") {
      dlg.openFiles(acc).then(function (files) { if (files && files.length) addFiles(files); });
      return;
    }
    var inp = document.createElement("input");
    inp.type = "file"; inp.multiple = true; inp.accept = acc;
    inp.addEventListener("change", function () { if (inp.files && inp.files.length) addFiles(inp.files); inp.value = ""; });
    inp.click();
  }

  // ---------- 4. Thumbnails ----------
  // One upright picture per source page ("<src>:<idx>"), drawn turned
  // into each card's canvas, so rotating never renders again.
  var THUMB_W = 180;
  var base = {};            // "<src>:<idx>" -> canvas | ImageBitmap
  var pjsDocs = {};         // src id -> Promise<PDF.js document>
  var queue = [], rendering = false;

  var LIBSRC = "../vendor/pdfjs/pdf.min.js", WORKER = "../vendor/pdfjs/pdf.worker.min.js";
  var pdfjsP = null;
  function pdfjs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsP) return pdfjsP;
    pdfjsP = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.type = "module"; s.src = LIBSRC;
      s.onload = function () {
        if (window.pdfjsLib) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER; res(window.pdfjsLib); }
        else rej(new Error("pdfjs"));
      };
      s.onerror = function () { pdfjsP = null; rej(new Error("pdfjs")); };
      document.head.appendChild(s);
    });
    return pdfjsP;
  }
  function pjsDoc(src) {
    if (!pjsDocs[src.id]) {
      pjsDocs[src.id] = pdfjs().then(function (lib) {
        // PDF.js takes over (detaches) the buffer it gets: hand it a copy
        return lib.getDocument({ data: src.bytes.slice(), isEvalSupported: false, enableXfa: false,
                                 disableAutoFetch: true, disableStream: true, stopAtErrors: false }).promise;
      });
      pjsDocs[src.id].then(null, function () { delete pjsDocs[src.id]; });
    }
    return pjsDocs[src.id];
  }

  function baseKey(p) { return p.src + ":" + p.idx; }

  function wantThumb(p) {
    var k = baseKey(p);
    if (base[k] || queue.indexOf(k) !== -1) return;
    queue.push(k);
    pump();
  }
  function pump() {
    if (rendering || !queue.length) return;
    rendering = true;
    var k = queue.shift(), i = k.lastIndexOf(":"), src = sources[k.slice(0, i)], idx = +k.slice(i + 1);
    var job = !src ? Promise.resolve() : src.kind === "image" ? Promise.resolve(src.thumb).then(function (b) { base[k] = b; })
      : pjsDoc(src).then(function (doc) { return doc.getPage(idx + 1); }).then(function (pg) {
          var dpr = Math.min(2, window.devicePixelRatio || 1);
          var v1 = pg.getViewport({ scale: 1 });
          var vp = pg.getViewport({ scale: (THUMB_W * dpr) / Math.max(v1.width, v1.height) * 1.3 });
          var cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.floor(vp.width)); cv.height = Math.max(1, Math.floor(vp.height));
          var ctx = cv.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
          return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
            base[k] = cv;
            try { pg.cleanup(); } catch (e) {}
          });
        });
    job.then(null, function () { base[k] = "bad"; }).then(function () {
      rendering = false;
      [].forEach.call(document.querySelectorAll('canvas[data-base="' + k + '"]'), drawThumb);
      pump();
    });
  }

  // Draw the base picture of a card turned by its rotation.
  function drawThumb(cv) {
    var k = cv.getAttribute("data-base"), rot = +cv.getAttribute("data-rot") || 0, b = base[k];
    var card = cv.closest(".card");
    if (!b || !card) return;
    if (b === "bad") { card.classList.add("thumb-bad"); return; }
    var k0 = k.slice(0, k.lastIndexOf(":")), src = sources[k0];
    if (src && src.kind === "image") b = picturePage(src, b, 400);
    var bw = b.width, bh = b.height, turned = rot === 90 || rot === 270;
    var w = turned ? bh : bw, h = turned ? bw : bh;
    var s = 400 / Math.max(w, h);
    cv.width = Math.max(1, Math.round(w * s)); cv.height = Math.max(1, Math.round(h * s));
    var ctx = cv.getContext("2d");
    ctx.save();
    ctx.translate(cv.width / 2, cv.height / 2);
    ctx.rotate(rot * Math.PI / 180);
    var dw = bw * s, dh = bh * s;
    ctx.drawImage(b, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    var i = indexOf(card.getAttribute("data-key"));
    if (i !== -1) drawMarks(ctx, pages[i], i, pages.length, cv.width, cv.height, function () { drawThumb(cv); });
    card.classList.add("thumb-ok");
  }

  // What the PDF gets on top of a page, drawn on a picture of the
  // turned page (cw × ch pixels): additions, watermark, page number.
  var ovImgs = {};
  function ovImage(src, redraw) {
    var im = ovImgs[src];
    if (!im) { im = new Image(); im.src = src; ovImgs[src] = im; }
    if (!im.complete && redraw) im.addEventListener("load", redraw, { once: true });
    return im;
  }
  var CSS_COLOR = { black: "#121217", blue: "#1a3b99", red: "#bf1a1f", green: "#1a8038", yellow: "#ffd61a", white: "#ffffff" };
  var SANS = '"ScanPdfSans", "Noto Sans", sans-serif';
  // A shape or a drawing on a canvas, around (0, 0) (core.ovParts).
  function drawParts(ctx, o, u) {
    if (typeof Path2D !== "function") return;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    C.ovParts(o, u).forEach(function (part) {
      var path = new Path2D(part.d);
      ctx.globalAlpha = part.op;
      if (part.fill) { ctx.fillStyle = CSS_COLOR[part.fill]; ctx.fill(path); }
      if (part.stroke) { ctx.strokeStyle = CSS_COLOR[part.stroke]; ctx.lineWidth = part.sw; ctx.stroke(path); }
    });
    ctx.globalAlpha = 1;
  }
  // A field's fill and edge per signer (scanpdf.css .ov-s2 … .ov-s5).
  var FIELD_TINT = { 1: ["rgba(255, 214, 26, 0.3)", "#b8860b"], 2: ["rgba(80, 170, 255, 0.28)", "#1f6fb8"],
                     3: ["rgba(90, 200, 120, 0.28)", "#2c8a4b"], 4: ["rgba(240, 120, 200, 0.26)", "#b23a8a"],
                     5: ["rgba(255, 150, 60, 0.28)", "#b85a0b"] };
  function drawMarks(ctx, p, i, total, cw, ch, redraw) {
    var g = geomOf(p);
    if (!g) return;
    var d = C.dispSize(g.W, g.H, g.R), k = cw / d[0], S = Math.min(g.W, g.H);
    (p.ov || []).forEach(function (o) {
      var v = C.ovDisp(o, g.W, g.H, g.R);
      ctx.save();
      ctx.translate(v.fx * cw, v.fy * ch);
      ctx.rotate(v.turn * Math.PI / 180);
      if (o.t === "img") {
        var im = ovImage(o.src, redraw), w = o.w * S * k, h = o.h * S * k;
        if (im.complete && im.naturalWidth) ctx.drawImage(im, -w / 2, -h / 2, w, h);
      } else if (o.t === "shape" || o.t === "ink") {
        drawParts(ctx, o, S * k);
      } else if (o.t === "field") {
        var fw = o.w * S * k, fh = o.h * S * k;
        var fc = FIELD_TINT[o.s || 1] || FIELD_TINT[1];
        ctx.fillStyle = fc[0];
        ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
        ctx.strokeStyle = fc[1];
        ctx.lineWidth = Math.max(1, fh * 0.04);
        if (ctx.setLineDash) ctx.setLineDash([4, 3]);
        ctx.strokeRect(-fw / 2, -fh / 2, fw, fh);
      } else {
        var fs = o.fs * S * k;
        ctx.font = fs + "px " + SANS;
        ctx.fillStyle = CSS_COLOR[o.color] || CSS_COLOR.black;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(o.text, 0, C.BASELINE * fs);
      }
      ctx.restore();
    });
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    if (docOpts.wm.on) {
      var text = docOpts.wm.text.trim();
      ctx.font = "100px " + SANS;
      var ws = C.wmSize(ctx.measureText(text).width / 100, d[0], d[1]) * k;
      ctx.save();
      ctx.translate(cw / 2, ch / 2);
      ctx.rotate(-Math.PI / 4);
      ctx.font = ws + "px " + SANS;
      ctx.globalAlpha = C.WM_OP[docOpts.wm.op];
      ctx.fillStyle = "#808080";
      ctx.fillText(text, 0, C.BASELINE * ws);
      ctx.restore();
    }
    if (docOpts.num.on) {
      var ns = C.numSize(S), c = C.numCenter(docOpts.num.pos, d[0], d[1], ns);
      ctx.font = ns * k + "px " + SANS;
      ctx.fillStyle = "#333";
      ctx.fillText(C.numText(docOpts, i, total), c[0] * k, (c[1] + C.BASELINE * ns) * k);
    }
    ctx.restore();
  }

  // A picture's card shows the page it becomes (size and margin from
  // the Picture pages choices), white around the picture; `side` is
  // the long side in pixels.
  function picturePage(src, thumb, side) {
    var pp = C.prefsFor(src, prefs), size = C.pageFor(src.img.w, src.img.h, pp);
    var sc = side / Math.max(size[0], size[1]);
    var cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(size[0] * sc)); cv.height = Math.max(1, Math.round(size[1] * sc));
    var ctx = cv.getContext("2d"), r = C.fitRect(src.img.w, src.img.h, size[0], size[1], pp.margin);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(thumb, r.x * sc, (size[1] - r.y - r.h) * sc, r.w * sc, r.h * sc);
    return cv;
  }

  var io = typeof IntersectionObserver === "function" ? new IntersectionObserver(function (ents) {
    ents.forEach(function (e) {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      var key = e.target.getAttribute("data-key");
      var p = pages.filter(function (x) { return x.key === key; })[0];
      if (p) wantThumb(p);
    });
  }, { rootMargin: "300px" }) : null;

  // ---------- 5. Page list: render, select, edit, drag ----------
  function selKeys() { return pages.filter(function (p) { return sel[p.key]; }).map(function (p) { return p.key; }); }
  function pruneSel() {
    var live = {};
    pages.forEach(function (p) { live[p.key] = true; });
    Object.keys(sel).forEach(function (k) { if (!live[k]) delete sel[k]; });
  }

  function cardLabel(p, i) {
    var src = sources[p.src], parts = [];
    parts.push(src.kind === "image" ? t("card.img", { n: i + 1, file: src.name })
                                    : t("card", { n: i + 1, file: src.name, p: p.idx + 1 }));
    if (p.rot) parts.push(t("card.rot", { deg: p.rot }));
    if (p.ov && p.ov.length) parts.push(tn("card.ov", p.ov.length));
    if (hasText(p)) parts.push(t("card.txt"));
    return parts.join(", ");
  }

  function renderGrid() {
    var grid = $("grid"), focusKey = document.activeElement && document.activeElement.getAttribute &&
               document.activeElement.getAttribute("data-key");
    if (io) io.disconnect();
    grid.textContent = "";
    var multi = Object.keys(C.usedSources(pages)).length > 1;
    pages.forEach(function (p, i) {
      var src = sources[p.src];
      var li = el("li", "card" + (sel[p.key] ? " sel" : "") + (p.ov && p.ov.length ? " has-ov" : "") + (hasText(p) ? " has-txt" : ""));
      li.setAttribute("data-key", p.key);
      li.style.setProperty("--src-hue", String(src.hue));
      var b = el("button", "card-main");
      b.type = "button";
      b.setAttribute("data-key", p.key);
      b.setAttribute("aria-pressed", sel[p.key] ? "true" : "false");
      b.setAttribute("aria-label", cardLabel(p, i));
      var box = el("span", "thumb");
      var cv = document.createElement("canvas");
      cv.setAttribute("data-base", baseKey(p));
      cv.setAttribute("data-rot", String(p.rot));
      box.appendChild(cv);
      b.appendChild(box);
      var tick = el("span", "tick");
      tick.innerHTML = ICON.check;
      b.appendChild(tick);
      var cap = el("span", "cap");
      cap.appendChild(el("span", "num", String(i + 1)));
      if (hasText(p)) { var tm = el("span", "txt-mark"); tm.innerHTML = ICON.text; cap.appendChild(tm); }
      if (multi || src.kind === "image") {
        var from = el("span", "from", src.kind === "image" ? src.name : src.name + " · " + (p.idx + 1));
        cap.appendChild(from);
      }
      b.appendChild(cap);
      li.appendChild(b);
      var grip = el("span", "grip");
      grip.innerHTML = ICON.grip;
      grip.setAttribute("aria-hidden", "true");
      li.appendChild(grip);
      var pen = el("button", "pen");
      pen.type = "button";
      pen.setAttribute("data-key", p.key);
      pen.innerHTML = ICON.pen;
      setLabel(pen, t("btn.edit") + " · " + (i + 1));
      li.appendChild(pen);
      grid.appendChild(li);
      if (base[baseKey(p)]) drawThumb(cv);
      else if (io) io.observe(li);
      else wantThumb(p);
    });
    if (focusKey) {
      var f = grid.querySelector('button[data-key="' + focusKey + '"]');
      if (f) f.focus({ preventScroll: true });
    }
  }

  function renderBars() {
    var has = pages.length > 0, n = selKeys().length;
    $("drop").hidden = has;
    $("pages-sec").hidden = !has;
    $("selbar").hidden = !has;
    $("foot").hidden = !has;
    $("clear-btn").hidden = !has;
    $("undo-btn").disabled = !hist.past.length;
    $("redo-btn").disabled = !hist.future.length;
    $("sel-info").textContent = n ? tn("info.sel", pages.length, { s: n }) : tn("info.pages", pages.length);
    var all = n === pages.length && n > 0;
    setLabel($("sel-all"), all ? t("btn.selNone") : t("btn.selAll"));
    $("sel-all").classList.toggle("on", all);
    ["sel-left", "sel-right", "sel-rotl", "sel-rotr", "sel-dup", "sel-extract", "sel-del"].forEach(function (id) {
      $(id).disabled = !n;
    });
    var used = C.usedSources(pages), size = 0, files = 0;
    Object.keys(used).forEach(function (id) { files++; size += sources[id].size; });
    $("foot-info").textContent = tn("foot.files", files, { size: C.sizeLabel(size, LANG) });
    $("opt-btn").classList.toggle("on", docOpts.num.on || docOpts.wm.on);
  }
  function renderAll() { pruneSel(); renderGrid(); renderBars(); }
  function renderSel() {
    [].forEach.call(document.querySelectorAll("#grid .card"), function (li) {
      var k = li.getAttribute("data-key"), on = !!sel[k];
      li.classList.toggle("sel", on);
      li.firstChild.setAttribute("aria-pressed", on ? "true" : "false");
    });
    renderBars();
  }

  // An edit of the list: remember the old one for Undo.
  function edit(next) {
    C.record(hist, pages);
    pages = next;
    renderAll();
  }

  function toggle(key, range) {
    if (range && lastClicked && lastClicked !== key) {
      var a = indexOf(lastClicked), b = indexOf(key);
      if (a !== -1 && b !== -1) {
        var lo = Math.min(a, b), hi = Math.max(a, b);
        for (var i = lo; i <= hi; i++) sel[pages[i].key] = true;
        renderSel();
        return;
      }
    }
    if (sel[key]) delete sel[key]; else sel[key] = true;
    lastClicked = key;
    renderSel();
  }
  function indexOf(key) {
    for (var i = 0; i < pages.length; i++) if (pages[i].key === key) return i;
    return -1;
  }

  function selectAll() {
    var all = selKeys().length === pages.length;
    sel = {};
    if (!all) pages.forEach(function (p) { sel[p.key] = true; });
    renderSel();
  }
  function actMove(delta) { var k = selKeys(); if (k.length) edit(C.moveStep(pages, k, delta)); }
  function actRotate(deg) { var k = selKeys(); if (k.length) edit(C.rotate(pages, k, deg)); }
  function actDup() { var k = selKeys(); if (k.length) edit(C.duplicate(pages, k, mkKey)); }
  function actDelete(keys) {
    var k = keys || selKeys();
    if (!k.length) return;
    edit(C.remove(pages, k));
    showToast(tn("toast.deleted", k.length));
  }
  function actUndo() {
    var prev = C.undo(hist, pages);
    if (!prev) return;
    pages = prev; renderAll(); say(t("toast.undo"));
  }
  function actRedo() {
    var next = C.redo(hist, pages);
    if (!next) return;
    pages = next; renderAll(); say(t("toast.redo"));
  }

  // Drag to move: mouse and pen from anywhere on a card, touch from
  // the grip (so the page still scrolls). The selected pages move
  // together when the dragged one is selected, else only that one.
  var drag = null;
  function onPointerDown(e) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    var li = e.target.closest && e.target.closest(".card");
    if (!li || e.target.closest(".pen")) return;
    var onGrip = !!e.target.closest(".grip");
    if (e.pointerType === "touch" && !onGrip) return;
    var key = li.getAttribute("data-key");
    drag = { key: key, x: e.clientX, y: e.clientY, id: e.pointerId, on: false, li: li, at: -1, grip: onGrip };
    if (onGrip) { e.preventDefault(); startDrag(); }
  }
  function startDrag() {
    drag.on = true;
    drag.keys = sel[drag.key] ? selKeys() : [drag.key];
    document.body.classList.add("dragging");
    drag.keys.forEach(function (k) {
      var n = document.querySelector('#grid .card[data-key="' + k + '"]');
      if (n) n.classList.add("lifted");
    });
  }
  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) {
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 8) return;
      startDrag();
    }
    e.preventDefault();
    var hit = document.elementFromPoint(e.clientX, e.clientY);
    var li = hit && hit.closest ? hit.closest("#grid .card") : null;
    clearMarks();
    if (!li) { drag.at = -1; autoScroll(e.clientY); return; }
    var r = li.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
    var i = indexOf(li.getAttribute("data-key"));
    drag.at = i + (after ? 1 : 0);
    li.classList.add(after ? "mark-after" : "mark-before");
    autoScroll(e.clientY);
  }
  function autoScroll(y) {
    var m = $("main"), r = m.getBoundingClientRect();
    if (y < r.top + 40) m.scrollTop -= 14;
    else if (y > r.bottom - 40) m.scrollTop += 14;
  }
  function clearMarks() {
    [].forEach.call(document.querySelectorAll("#grid .mark-before, #grid .mark-after"), function (n) {
      n.classList.remove("mark-before", "mark-after");
    });
  }
  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag;
    drag = null;
    if (!d.on) return;
    document.body.classList.remove("dragging");
    clearMarks();
    [].forEach.call(document.querySelectorAll("#grid .lifted"), function (n) { n.classList.remove("lifted"); });
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 0);
    if (d.at < 0) return;
    var next = C.moveTo(pages, d.keys, d.at);
    var same = next.every(function (p, i) { return p.key === pages[i].key; });
    if (same) return;
    edit(next);
    say(t("live.moved", { to: indexOf(d.keys[0]) + 1 }));
  }
  var suppressClick = false;

  // ---------- 6. Building and saving PDFs ----------
  // Page geometry (unturned size, turn, box) from pdf-lib; null when
  // the page can't be read.
  function geomOf(p) {
    try { return OPS.geom(window.PDFLib, sources, p, prefs); } catch (e) { return null; }
  }

  // Text in a PDF needs a font with Greek: Noto Sans through fontkit,
  // both fetched the first time they are needed (precached).
  var fontP = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = src;
      sc.onload = res;
      sc.onerror = function () { sc.remove(); rej(codeErr("font")); };
      document.head.appendChild(sc);
    });
  }
  function pdfFont() {
    if (!fontP) {
      var kit = window.fontkit ? Promise.resolve() : loadScript("../vendor/pdf-lib/fontkit.umd.min.js");
      var bytes = fetch("../vendor/noto/NotoSans-Regular.ttf").then(function (r) {
        if (!r.ok) throw codeErr("font");
        return r.arrayBuffer();
      });
      fontP = Promise.all([kit, bytes]).then(function (a) {
        if (!window.fontkit) throw codeErr("font");
        return { fontkit: window.fontkit, bytes: new Uint8Array(a[1]) };
      });
      fontP.then(null, function () { fontP = null; });
    }
    return fontP.then(null, function () { throw codeErr("font"); });
  }
  function needsFont(list) {
    return docOpts.num.on || docOpts.wm.on ||
           list.some(function (p) {
             var r = ocrBy[baseKey(p)];
             return (r && r.words && r.words.length) || (p.ov || []).some(function (o) { return o.t === "text"; });
           });
  }

  function buildPdf(list, title) {
    var f = needsFont(list) ? pdfFont() : Promise.resolve(null);
    return f.then(function (font) {
      return OPS.build(window.PDFLib, sources, list, prefs, { title: title, opts: docOpts, font: font, ocr: ocrRecords() });
    }).then(function (bytes) {
      return new Blob([bytes], { type: "application/pdf" });
    });
  }

  // Make a PDF smaller: every page rendered (PDF.js) at the level's
  // resolution, saved as JPEG, and the JPEGs put into a new PDF.
  // The text read from the pages (wave 4) stays: it is put back on the
  // pictures, so a smaller scan can still be searched.
  function compressPdf(blob, level, title, src) {
    var L = C.COMPRESS[level], recs = ocrRecords(true), font = null;
    var keep = src.some(function (p) { return recs[baseKey(p)]; });
    return Promise.all([pdfjs(), readBytes(blob), keep ? pdfFont() : null]).then(function (a) {
      font = a[2];
      return a[0].getDocument({ data: a[1], isEvalSupported: false, enableXfa: false,
                                disableAutoFetch: true, disableStream: true }).promise;
    }).then(function (doc) {
      var list = [], n = doc.numPages;
      var chain = Promise.resolve();
      for (var i = 1; i <= n; i++) {
        (function (i) {
          chain = chain.then(function () {
            showBusy(t("busy.compress", { i: i, n: n }));
            return doc.getPage(i).then(function (pg) {
              var v1 = pg.getViewport({ scale: 1 });
              var vp = pg.getViewport({ scale: C.renderScale(v1.width, v1.height, L.dpi) });
              var cv = document.createElement("canvas");
              cv.width = Math.max(1, Math.floor(vp.width)); cv.height = Math.max(1, Math.floor(vp.height));
              var ctx = cv.getContext("2d");
              ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
              return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                return new Promise(function (res, rej) {
                  cv.toBlob(function (b) { b ? res(b) : rej(codeErr("build")); }, "image/jpeg", L.q);
                });
              }).then(readBytes).then(function (bytes) {
                var p = src[i - 1], words = p ? OPS.wordsFor(window.PDFLib, sources, p, prefs, recs[baseKey(p)] || null, true) : [];
                list.push({ bytes: bytes, w: v1.width, h: v1.height, words: words });
                cv.width = cv.height = 0;
                try { pg.cleanup(); } catch (e) {}
              });
            });
          });
        })(i);
      }
      return chain.then(function () {
        try { doc.destroy(); } catch (e) {}
        return OPS.fromImages(window.PDFLib, list, { title: title, opts: docOpts, font: font });
      });
    }).then(function (bytes) { return new Blob([bytes], { type: "application/pdf" }); });
  }

  function defaultBase() {
    var used = C.usedSources(pages);
    var first = srcOrder.filter(function (id) { return used[id]; })[0];
    return first ? C.baseName(sources[first].name) : "Document";
  }

  function saveBlob(blob, name) {
    var dlg = dialogHost();
    if (dlg && typeof dlg.saveFile === "function") {
      return dlg.saveFile({ blob: blob, filename: name, mime: blob.type || "application/pdf",
                            types: [{ description: name, accept: blob.type === "application/zip" ? { "application/zip": [".zip"] } : { "application/pdf": [".pdf"] } }] });
    }
    // Standalone: a plain download.
    var a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 40000);
    return Promise.resolve({ ok: true, mode: "download" });
  }

  // Files: a free name in the folder ("Name (2).pdf" when taken).
  function freeDiskPath(fs, dir, name) {
    var m = /^(.*?)(\.[a-z0-9]+)?$/i.exec(name), b = m[1], ext = m[2] || "";
    function tryN(n) {
      var p = dir + "/" + b + (n > 1 ? " (" + n + ")" : "") + ext;
      return fs.stat(p).then(function (st) { return st && n < 999 ? tryN(n + 1) : p; }, function () { return p; });
    }
    return tryN(1);
  }
  function writeToFiles(blob, dir, name) {
    var fs = fsApi();
    if (!fs) return Promise.reject(codeErr("write"));
    return freeDiskPath(fs, dir, name).then(function (p) {
      return fs.writeBlob(p, blob).then(function () { return p; });
    }).then(null, function () { throw codeErr("write"); });
  }
  function shortDir(dir) { return dir.slice(C.ROOT.length + 1).split("/").join(" › "); }

  function doSave(list, name, dest, cmp, read) {
    var sizes = null, stopped = false;
    var first = read ? readPages(list, prefs.ocr, !!C.COMPRESS[cmp]).then(function (r) { stopped = r.stopped; }, function () {
      showToast(t("ocr.errSave"));
    }) : Promise.resolve();
    return first.then(function () {
      if (stopped) return null;              // Stop: nothing is saved
      showBusy(t(needsFont(list) && !fontP ? "busy.font" : "busy.build"));
      return buildPdf(list, C.baseName(name));
    }).then(function (blob) {
      if (!blob || !C.COMPRESS[cmp]) return blob;
      return compressPdf(blob, cmp, C.baseName(name), list).then(function (small) {
        // A PDF of text is often smaller than its pictures: keep it then
        if (small.size >= blob.size) { sizes = "same"; return blob; }
        sizes = { a: C.sizeLabel(blob.size, LANG), b: C.sizeLabel(small.size, LANG) };
        return small;
      });
    }).then(function (blob) {
      if (!blob) { showToast(t("ocr.notSaved")); return; }
      showBusy(t("busy.save"));
      if (dest === "files") {
        return writeToFiles(blob, C.diskDir(), name).then(function (path) {
          indexDoc(path, name, list);
          var dir = shortDir(C.diskDir());
          if (prefs.docs === "on" && toDocsInbox(path)) { showToast(t("toast.savedDocs", { dir: dir })); return; }
          showToast(sizes && sizes.a ? t("toast.smallerFiles", { dir: dir, a: sizes.a, b: sizes.b })
                    : sizes ? t("toast.notSmaller") : t("toast.savedFiles", { dir: dir }));
        });
      }
      hideBusy();
      return saveBlob(blob, name).then(function (res) {
        if (res && res.ok) showToast(sizes && sizes.a ? t("toast.smaller", sizes) : sizes ? t("toast.notSmaller") : t("toast.saved"));
      });
    }).then(hideBusy, function (e) {
      hideBusy();
      try { console.error("[orOS] scanpdf save:", e); } catch (x) {}
      showToast(t(e && e.code === "write" ? "err.write" : e && e.code === "font" ? "err.font" : "err.build"));
    });
  }

  function doSplit(ranges, dest) {
    var b = defaultBase(), made = [], taken = {};
    var chain = ranges.reduce(function (c, r, i) {
      return c.then(function () {
        showBusy(t("busy.split", { i: i + 1, n: ranges.length }));
        return buildPdf(pages.slice(r[0] - 1, r[1]), b).then(function (blob) {
          made.push({ name: C.uniqueName(C.outName(b, C.rangeLabel(r)), taken), blob: blob });
        });
      });
    }, Promise.resolve());
    return chain.then(function () {
      showBusy(t("busy.save"));
      if (dest === "files") {
        var dir = C.diskDir() + "/" + (C.cleanName(b) || "Document");
        return made.reduce(function (c, f) {
          return c.then(function () { return writeToFiles(f.blob, dir, f.name); });
        }, Promise.resolve()).then(function () {
          showToast(t("toast.savedFiles", { dir: shortDir(dir) }));
        });
      }
      var B = window.OrosBundle;
      if (!B || typeof B._zip !== "function") throw codeErr("zip");
      return Promise.all(made.map(function (f) { return readBytes(f.blob); })).then(function (bytes) {
        var entries = made.map(function (f, i) { return { name: f.name, data: bytes[i] }; });
        return B._zip(entries, new Date());
      }).then(function (zipBytes) {
        hideBusy();
        return saveBlob(new Blob([zipBytes], { type: "application/zip" }), C.zipName(b)).then(function (res) {
          if (res && res.ok) showToast(t("toast.split", { n: made.length }));
        });
      });
    }).then(hideBusy, function (e) {
      hideBusy();
      try { console.error("[orOS] scanpdf split:", e); } catch (x) {}
      showToast(t(e && e.code === "write" ? "err.write" : e && e.code === "zip" ? "err.zip" : e && e.code === "font" ? "err.font" : "err.build"));
    });
  }

  // ---------- 7. Dialogs: save, split, picture pages, clear ----------
  var modalOk = null, modalReturn = null;
  function openModal(title, body, okText, onOk, danger) {
    modalReturn = document.activeElement;
    $("modal-title").textContent = title;
    var mb = $("modal-body");
    mb.textContent = "";
    mb.appendChild(body);
    var ok = $("modal-ok");
    $("modal-cancel").textContent = t("btn.cancel");
    $("modal-cancel").hidden = false;
    listOpen = false;
    ok.textContent = okText;
    ok.classList.toggle("danger", !!danger);
    ok.disabled = false;
    modalOk = onOk;
    $("modal-veil").hidden = false;
    var first = mb.querySelector("input:not([type=radio]), input[type=radio]:checked, select") || ok;
    setTimeout(function () { first.focus(); if (first.select && first.type === "text") first.select(); }, 0);
  }
  function closeModal() {
    $("modal-veil").hidden = true;
    modalOk = null;
    listOpen = false;
    if (modalReturn && modalReturn.focus) { try { modalReturn.focus({ preventScroll: true }); } catch (e) {} }
  }
  function field(labelText, control) {
    var lab = el("label", "field");
    lab.appendChild(el("span", "field-l", labelText));
    lab.appendChild(control);
    return lab;
  }
  function radio(name, value, text, checked, disabled) {
    var lab = el("label", "opt");
    var inp = document.createElement("input");
    inp.type = "radio"; inp.name = name; inp.value = value; inp.checked = !!checked; inp.disabled = !!disabled;
    lab.appendChild(inp);
    lab.appendChild(el("span", "opt-t", text));
    return lab;
  }
  function radioVal(root, name) {
    var c = root.querySelector('input[name="' + name + '"]:checked');
    return c ? c.value : "";
  }
  function select(opts, value) {
    var s = document.createElement("select");
    opts.forEach(function (o) {
      var op = document.createElement("option");
      op.value = o[0]; op.textContent = o[1]; op.selected = o[0] === value;
      s.appendChild(op);
    });
    return s;
  }

  function saveDialog(extract) {
    var list = extract ? pages.filter(function (p) { return sel[p.key]; }) : pages.slice();
    if (!list.length) return;
    var body = el("div", "form");
    var name = document.createElement("input");
    name.type = "text"; name.maxLength = 120; name.spellcheck = false;
    name.value = defaultBase() + (extract ? " (" + list.length + ")" : "");
    body.appendChild(field(t("save.name"), name));
    body.appendChild(el("p", "hint small", tn("save.pages", list.length)));
    body.appendChild(whereChoice("dest", prefs.dest, "save.device", "save.files"));
    // In Files: also give it to Files › Documents (files/docs.js reads
    // the inbox the next time Files runs; nothing else is shared).
    var toDocs = check(t("save.docs"), prefs.docs === "on");
    body.appendChild(toDocs.row);
    function syncDocs() { toDocs.row.hidden = (radioVal(body, "dest") || "device") !== "files"; }
    body.addEventListener("change", syncDocs);
    syncDocs();
    var cmp = select([["off", t("cmp.off")], ["light", t("cmp.light")], ["medium", t("cmp.medium")], ["strong", t("cmp.strong")]], prefs.cmp);
    body.appendChild(field(t("cmp.label"), cmp));
    var cHint = el("p", "hint small", t("cmp.hint"));
    body.appendChild(cHint);
    function syncCmp() { cHint.hidden = cmp.value === "off"; }
    cmp.addEventListener("change", syncCmp);
    syncCmp();
    // Make it searchable: read the text of the pages first (wave 4)
    var read = check(t("save.read"), wantsRead(list)), lang = langChoice(prefs.ocr);
    var rFields = el("div", "opt-fields");
    rFields.appendChild(field(t("ocr.lang"), lang));
    rFields.appendChild(el("p", "hint small", t("save.readHint")));
    body.appendChild(read.row);
    body.appendChild(rFields);
    function syncRead() { rFields.hidden = !read.box.checked; }
    read.box.addEventListener("change", syncRead);
    syncRead();
    openModal(t(extract ? "save.extract" : "save.title"), body, t("btn.saveIt"), function () {
      var dest = radioVal(body, "dest") || "device";
      var P = C.readPrefs({ cmp: cmp.value, ocr: lang.value });
      prefs.dest = dest; prefs.cmp = P.cmp; prefs.ocr = P.ocr;
      prefs.docs = toDocs.box.checked ? "on" : "off";
      // remember a choice that differs from what "auto" would pick
      if (read.box.checked !== wantsRead(list) || prefs.read !== "auto") prefs.read = read.box.checked ? "on" : "off";
      savePrefs();
      closeModal();
      doSave(list, C.withPdf(name.value || defaultBase()), dest, prefs.cmp, read.box.checked);
    });
  }
  function whereChoice(nm, value, devKey, filesKey) {
    var box = el("fieldset", "seg");
    box.appendChild(el("legend", "field-l", t(nm === "dest" ? "save.where" : "split.out")));
    var canFiles = !!fsApi();
    box.appendChild(radio(nm, "device", t(devKey), value !== "files" || !canFiles));
    box.appendChild(radio(nm, "files", t(filesKey, { dir: shortDir(C.diskDir()) }), value === "files" && canFiles, !canFiles));
    if (!canFiles) box.appendChild(el("p", "hint small", t("save.filesOff")));
    return box;
  }

  function splitDialog() {
    if (!pages.length) return;
    var body = el("div", "form");
    var box = el("fieldset", "seg");
    box.appendChild(radio("mode", "each", t("split.each"), true));
    var everyRow = radio("mode", "every", t("split.every"), false);
    var n = document.createElement("input");
    n.type = "number"; n.min = "1"; n.max = String(pages.length); n.value = "2"; n.className = "num-in";
    n.setAttribute("aria-label", t("split.everyN"));
    everyRow.appendChild(n);
    everyRow.appendChild(el("span", "opt-t", t("split.everyN")));
    box.appendChild(everyRow);
    var rRow = radio("mode", "ranges", t("split.ranges"), false);
    box.appendChild(rRow);
    var rng = document.createElement("input");
    rng.type = "text"; rng.placeholder = t("split.rangesHint"); rng.className = "rng-in"; rng.spellcheck = false;
    rng.setAttribute("aria-label", t("split.ranges"));
    box.appendChild(rng);
    body.appendChild(box);
    var preview = el("p", "hint small preview");
    preview.setAttribute("aria-live", "polite");
    body.appendChild(preview);
    body.appendChild(whereChoice("out", prefs.dest, "split.zip", "split.folder"));
    var plan = null;
    function update() {
      var mode = radioVal(body, "mode");
      plan = C.splitPlan(mode, pages.length, mode === "every" ? n.value : rng.value);
      preview.classList.toggle("bad", !plan.ok);
      if (plan.ok) {
        var labels = plan.ranges.map(C.rangeLabel), shown = labels.slice(0, 8).join(", ") + (labels.length > 8 ? ", …" : "");
        preview.textContent = tn("split.preview", plan.ranges.length, { list: shown });
      } else {
        preview.textContent = t("split.err." + plan.err, { at: plan.at || "", n: pages.length });
      }
      $("modal-ok").disabled = !plan.ok;
    }
    n.addEventListener("input", function () { body.querySelector('input[value="every"]').checked = true; update(); });
    rng.addEventListener("input", function () { body.querySelector('input[value="ranges"]').checked = true; update(); });
    [].forEach.call(body.querySelectorAll('input[name="mode"]'), function (r) { r.addEventListener("change", update); });
    openModal(t("split.title"), body, t("btn.splitIt"), function () {
      if (!plan || !plan.ok) return;
      var dest = radioVal(body, "out") || "device";
      prefs.dest = dest; savePrefs();
      closeModal();
      doSplit(plan.ranges, dest);
    });
    update();
  }

  function check(text, on) {
    var lab = el("label", "opt");
    var inp = document.createElement("input");
    inp.type = "checkbox"; inp.checked = !!on;
    lab.appendChild(inp);
    lab.appendChild(el("span", "opt-t", text));
    return { row: lab, box: inp };
  }
  function textIn(value, max) {
    var inp = document.createElement("input");
    inp.type = "text"; inp.maxLength = max; inp.value = value || ""; inp.spellcheck = false;
    return inp;
  }

  function optionsDialog() {
    var body = el("div", "form");
    body.appendChild(el("p", "hint small", t("opt.hint")));
    // Picture pages: only when the list has pictures
    var hasPic = pages.some(function (p) { return sources[p.src].kind === "image"; });
    var size = select([["a4", t("pic.a4")], ["letter", t("pic.letter")], ["fit", t("pic.fit")]], prefs.size);
    var orient = select([["auto", t("pic.auto")], ["portrait", t("pic.portrait")], ["landscape", t("pic.landscape")]], prefs.orient);
    var margin = select([["none", t("pic.none")], ["small", t("pic.small")], ["normal", t("pic.normal")]], prefs.margin);
    var oField = field(t("pic.orient"), orient);
    if (hasPic) {
      var picSec = el("section", "opt-sec");
      picSec.appendChild(el("h3", "", t("pic.title")));
      picSec.appendChild(el("p", "hint small", t("pic.hint")));
      picSec.appendChild(field(t("pic.size"), size));
      picSec.appendChild(oField);
      picSec.appendChild(field(t("pic.margin"), margin));
      body.appendChild(picSec);
    }
    function syncPic() { oField.hidden = size.value === "fit"; }
    size.addEventListener("change", syncPic);
    syncPic();

    var N = docOpts.num, numSec = el("section", "opt-sec");
    numSec.appendChild(el("h3", "", t("num.title")));
    var numOn = check(t("num.on"), N.on);
    numSec.appendChild(numOn.row);
    var pos = select(C.NUM_POS.map(function (k) { return [k, t("num." + k)]; }), N.pos);
    var fmt = select([["n", t("num.n")], ["nt", t("num.nt")]], N.fmt);
    var startIn = document.createElement("input");
    startIn.type = "number"; startIn.min = "0"; startIn.max = "99999"; startIn.value = String(N.start);
    var numFields = el("div", "opt-fields");
    numFields.appendChild(field(t("num.pos"), pos));
    numFields.appendChild(field(t("num.fmt"), fmt));
    numFields.appendChild(field(t("num.start"), startIn));
    numSec.appendChild(numFields);
    body.appendChild(numSec);

    var W = docOpts.wm, wmSec = el("section", "opt-sec");
    wmSec.appendChild(el("h3", "", t("wm.title")));
    var wmOn = check(t("wm.on"), W.on);
    wmSec.appendChild(wmOn.row);
    var wmText = textIn(W.text || t("wm.def"), 60);
    var wmOp = select([["light", t("wm.light")], ["medium", t("wm.medium")], ["strong", t("wm.strong")]], W.op);
    var wmFields = el("div", "opt-fields");
    wmFields.appendChild(field(t("wm.text"), wmText));
    wmFields.appendChild(field(t("wm.op"), wmOp));
    wmSec.appendChild(wmFields);
    body.appendChild(wmSec);

    var docSec = el("section", "opt-sec");
    docSec.appendChild(el("h3", "", t("doc.title")));
    docSec.appendChild(el("p", "hint small", t("doc.hint")));
    var title = textIn(docOpts.title, 200), author = textIn(docOpts.author, 200);
    docSec.appendChild(field(t("doc.name"), title));
    docSec.appendChild(field(t("doc.author"), author));
    body.appendChild(docSec);

    // Universal search: the device-local list of PDFs saved into Files
    var idxSec = el("section", "opt-sec"), idxN = indexCount();
    idxSec.appendChild(el("h3", "", t("idx.title")));
    var idxHint = el("p", "hint small", tn("idx.hint", idxN));
    idxSec.appendChild(idxHint);
    var forget = el("button", "btn", t("idx.forget"));
    forget.type = "button";
    forget.disabled = !idxN;
    forget.addEventListener("click", function () {
      try { localStorage.removeItem(O.INDEX_KEY); } catch (e) {}
      idxHint.textContent = tn("idx.hint", 0);
      forget.disabled = true;
      say(t("idx.forgot"));
    });
    idxSec.appendChild(forget);
    body.appendChild(idxSec);

    function syncOn() {
      numFields.hidden = !numOn.box.checked;
      wmFields.hidden = !wmOn.box.checked;
    }
    numOn.box.addEventListener("change", syncOn);
    wmOn.box.addEventListener("change", syncOn);
    syncOn();

    openModal(t("opt.title"), body, t("btn.done"), function () {
      prefs = C.readPrefs(Object.assign({}, prefs, { size: size.value, orient: orient.value, margin: margin.value }));
      savePrefs();
      docOpts = C.readDocOpts({
        num: { on: numOn.box.checked, pos: pos.value, fmt: fmt.value, start: startIn.value },
        wm: { on: wmOn.box.checked, text: wmText.value, op: wmOp.value },
        title: title.value.trim(), author: author.value.trim()
      });
      closeModal();
      renderAll();
    });
  }

  function clearDialog() {
    var body = el("p", "", t("clear.body"));
    openModal(t("clear.title"), body, t("btn.clearIt"), function () {
      closeModal();
      Object.keys(pjsDocs).forEach(function (id) {
        pjsDocs[id].then(function (d) { try { d.destroy(); } catch (e) {} }, function () {});
      });
      sources = {}; srcOrder = []; pages = []; sel = {}; base = {}; pjsDocs = {}; queue = []; ocrBy = {};
      hist = C.history();
      renderAll();
      $("add-files").focus();
    }, true);
  }

  // ---------- 7b. Page editor: signatures, text, date ----------
  // Works on a copy of the additions of every page ({ key: [ov] });
  // Done puts the changed pages on the list as ONE undoable edit.
  var ed = null;          // { keys, at, ov: {}, changed: {}, sel, g, w, h, job }
  var nextOv = 1;
  function ovId() { return "o" + Date.now().toString(36) + (nextOv++); }

  function openEditor(key) {
    if (!pages.length || !window.PDFLib) return;
    var at = Math.max(0, indexOf(key));
    ed = { keys: pages.map(function (p) { return p.key; }), at: at, ov: {}, changed: {}, sel: null, job: 0, back: document.activeElement };
    pages.forEach(function (p) { ed.ov[p.key] = C.cloneOv(p.ov); });
    $("editor").hidden = false;
    document.body.classList.add("editing");
    showEdPage();
    setTimeout(function () { $("ed-sig").focus(); }, 0);
  }
  function edPage() { return pages[indexOf(ed.keys[ed.at])]; }
  function edList() { return ed.ov[ed.keys[ed.at]]; }
  function closeEditor(keep) {
    if (!ed) return;
    endDraw();
    showShapes(false);
    showFields(false);
    var e = ed, keys = Object.keys(e.changed);
    ed = null;
    $("editor").hidden = true;
    document.body.classList.remove("editing");
    $("ed-layer").textContent = "";
    if (keep && keys.length) {
      var map = {};
      keys.forEach(function (k) { map[k] = e.ov[k]; });
      edit(C.setOverlays(pages, map));
    }
    if (e.back && e.back.isConnected && e.back.focus) { try { e.back.focus({ preventScroll: true }); } catch (x) {} }
    else refocus(e.keys[e.at]);
  }
  function cancelEditor() {
    if (!ed) return;
    if (!Object.keys(ed.changed).length) { closeEditor(false); return; }
    openModal(t("ed.leaveTitle"), el("p", "", t("ed.leaveBody")), t("ed.leave"), function () {
      closeModal();
      closeEditor(false);
    }, true);
  }
  function edGo(d) {
    var i = ed.at + d;
    if (i < 0 || i >= ed.keys.length) return;
    ed.at = i; ed.sel = null;
    if (ed.draw) { ed.draw.id = null; ed.draw.strokes = []; }
    showEdPage();
  }

  // Lay the page out as large as the stage allows and render it.
  function showEdPage() {
    var p = edPage(), g = p && geomOf(p);
    if (!g) return;
    ed.g = g;
    $("ed-title").textContent = t("ed.title", { n: ed.at + 1, total: ed.keys.length });
    $("ed-prev").disabled = ed.at === 0;
    $("ed-next").disabled = ed.at === ed.keys.length - 1;
    var st = $("ed-stage"), d = C.dispSize(g.W, g.H, g.R);
    var aw = Math.max(80, st.clientWidth - 24), ah = Math.max(80, st.clientHeight - 24);
    var k = Math.min(aw / d[0], ah / d[1]);
    ed.w = Math.floor(d[0] * k); ed.h = Math.floor(d[1] * k);
    var pg = $("ed-page");
    pg.style.width = ed.w + "px"; pg.style.height = ed.h + "px";
    var cv = $("ed-canvas"), job = ++ed.job;
    pg.classList.add("loading");
    renderDisplay(p, ed.w, ed.h).then(function (img) {
      if (!ed || job !== ed.job) return;
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(ed.w * dpr); cv.height = Math.round(ed.h * dpr);
      var ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      pg.classList.remove("loading");
    }, function () { if (ed && job === ed.job) pg.classList.remove("loading"); });
    drawLayer();
  }

  // A picture of the page as it shows (turned), about w × h pixels.
  function renderDisplay(p, w, h) {
    var src = sources[p.src], dpr = Math.min(2, window.devicePixelRatio || 1);
    if (src.kind === "image") {
      return createImageBitmap(new Blob([src.img.bytes])).then(function (bmp) {
        var side = Math.max(w, h) * dpr, pp = picturePage(src, bmp, side);
        try { bmp.close(); } catch (e) {}
        var cv = document.createElement("canvas"), turned = p.rot % 180 !== 0;
        cv.width = turned ? pp.height : pp.width; cv.height = turned ? pp.width : pp.height;
        var ctx = cv.getContext("2d");
        ctx.translate(cv.width / 2, cv.height / 2);
        ctx.rotate(p.rot * Math.PI / 180);
        ctx.drawImage(pp, -pp.width / 2, -pp.height / 2);
        return cv;
      });
    }
    return pjsDoc(src).then(function (doc) { return doc.getPage(p.idx + 1); }).then(function (pg) {
      var rot = (pg.rotate + p.rot) % 360, v1 = pg.getViewport({ scale: 1, rotation: rot });
      var vp = pg.getViewport({ scale: (w * dpr) / v1.width, rotation: rot });
      var cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.floor(vp.width)); cv.height = Math.max(1, Math.floor(vp.height));
      var ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
      return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () { return cv; });
    });
  }

  // The additions as elements over the page.
  function drawLayer() {
    var layer = $("ed-layer");
    layer.textContent = "";
    edList().forEach(function (o) { layer.appendChild(ovEl(o)); });
    syncProps();
  }
  function ovEl(o) {
    var n = el("div", "ov ov-" + o.t + (o.t === "field" && o.s > 1 ? " ov-s" + o.s : "") + (ed.sel === o.id ? " on" : ""));
    n.setAttribute("data-id", o.id);
    n.tabIndex = 0;
    n.setAttribute("role", "button");
    if (o.t === "img") {
      var im = document.createElement("img");
      im.src = o.src; im.alt = ""; im.draggable = false;
      n.appendChild(im);
    } else if (o.t === "shape" || o.t === "ink") {
      n.appendChild(document.createElementNS(SVGNS, "svg")).setAttribute("aria-hidden", "true");
      if (isLine(o)) n.classList.add("ov-line");
    } else if (o.t === "field") {
      n.appendChild(el("span", "ov-fld", fieldText(o)));
    } else {
      n.appendChild(el("span", "ov-txt", o.text));
    }
    n.setAttribute("aria-label", ovLabel(o));
    (isLine(o) ? ["0", "1"] : [""]).forEach(function (end) {
      var hd = el("span", "ov-h" + (end ? " ov-h" + end : ""));
      hd.setAttribute("aria-hidden", "true");
      hd.title = end === "0" ? t("ed.start") : end === "1" ? t("ed.end") : t("ed.resize");
      if (end) hd.setAttribute("data-end", end);
      n.appendChild(hd);
    });
    placeOv(n, o);
    return n;
  }
  var SVGNS = "http://www.w3.org/2000/svg";
  var MIN_HIT = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? 36 : 24;
  function isLine(o) { return o.t === "shape" && (o.k === "line" || o.k === "arrow"); }
  function isCover(o) { return o.t === "shape" && o.fill && !o.sw; }
  function fieldText(o) {
    var who = docSigners() > 1 ? " · " + (o.s || 1) : "";
    return t("fld." + o.k) + who + (o.req ? " *" : "");
  }
  // How many signers the fields of the document ask for (field s).
  // While editing, the pages' additions as they are being edited.
  // skip: a field left out (the one being changed).
  function docSigners(skip) {
    var n = 1, lists = ed && ed.ov ? Object.keys(ed.ov).map(function (k) { return ed.ov[k]; }) : pages.map(function (p) { return p.ov || []; });
    lists.forEach(function (l) { (l || []).forEach(function (o) { if (o.t === "field" && o !== skip && o.s > n) n = o.s; }); });
    return n;
  }
  function ovLabel(o) {
    if (o.t === "field") return t("ed.itemField", { k: fieldText(o) });
    if (o.t === "img") return t(o.pic ? "ed.itemPic" : "ed.itemImg");
    if (o.t === "ink") return t(o.op < 1 ? "ed.itemMark" : "ed.itemInk");
    if (o.t === "shape") return isCover(o) ? t("ed.itemCover") : t("shape." + o.k);
    return t("ed.itemText", { text: o.text });
  }
  // The outline of a shape or drawing, drawn as SVG paths around the
  // element's centre.
  function drawSvg(svg, o, u) {
    svg.textContent = "";
    C.ovParts(o, u).forEach(function (part) {
      var pa = document.createElementNS(SVGNS, "path");
      pa.setAttribute("d", part.d);
      pa.setAttribute("fill", part.fill ? CSS_COLOR[part.fill] : "none");
      pa.setAttribute("stroke", part.stroke ? CSS_COLOR[part.stroke] : "none");
      pa.setAttribute("stroke-width", String(part.sw));
      pa.setAttribute("stroke-linecap", "round");
      pa.setAttribute("stroke-linejoin", "round");
      if (part.op < 1) pa.setAttribute("opacity", String(part.op));
      svg.appendChild(pa);
    });
  }
  function placeOv(n, o) {
    var g = ed.g, v = C.ovDisp(o, g.W, g.H, g.R), d = C.dispSize(g.W, g.H, g.R);
    var k = ed.w / d[0], S = Math.min(g.W, g.H);
    n.style.left = (v.fx * 100) + "%";
    n.style.top = (v.fy * 100) + "%";
    n.style.transform = "translate(-50%, -50%) rotate(" + v.turn + "deg)";
    if (o.t === "img" || o.t === "field") {
      n.style.width = (o.w * S * k) + "px";
      n.style.height = (o.h * S * k) + "px";
      if (o.t === "field") n.style.fontSize = Math.max(9, Math.min(16, o.h * S * k * 0.4)) + "px";
    } else if (o.t === "shape" || o.t === "ink") {
      // at least a finger's width to grab, whatever its size
      var u = S * k, w = Math.abs(o.w) * u, h = Math.abs(o.h) * u, pad = o.sw * u;
      n.style.width = Math.max(MIN_HIT, w + pad) + "px";
      n.style.height = Math.max(MIN_HIT, h + pad) + "px";
      drawSvg(n.querySelector("svg"), o, u);
      if (isLine(o)) {
        [].forEach.call(n.querySelectorAll(".ov-h"), function (hd) {
          var sg = hd.getAttribute("data-end") === "1" ? 1 : -1;
          hd.style.left = "calc(50% + " + (sg * o.w * u / 2) + "px)";
          hd.style.top = "calc(50% + " + (sg * o.h * u / 2) + "px)";
        });
      }
    } else {
      n.style.fontSize = (o.fs * S * k) + "px";
      n.style.color = CSS_COLOR[o.color] || CSS_COLOR.black;
    }
  }
  function ovById(id) { return edList().filter(function (o) { return o.id === id; })[0] || null; }
  function ovNode(id) { return $("ed-layer").querySelector('[data-id="' + id + '"]'); }
  function touched() { ed.changed[ed.keys[ed.at]] = true; }

  function selectOv(id) {
    ed.sel = id;
    [].forEach.call($("ed-layer").children, function (n) { n.classList.toggle("on", n.getAttribute("data-id") === id); });
    syncProps();
  }
  // The bar under the tools: the text of a text addition, the colour,
  // line width and fill of a shape or drawing (or of the pen while
  // drawing), Put on every page, Remove.
  var WIDTHS = { shape: [0.002, 0.004, 0.008], pen: [0.002, 0.004, 0.008], marker: [0.015, 0.025, 0.04] };
  function widthSet(o) { return o && o.t === "ink" ? (o.op < 1 ? WIDTHS.marker : WIDTHS.pen) : WIDTHS.shape; }
  function syncProps() {
    var o = ed && ed.sel ? ovById(ed.sel) : null, dr = ed && ed.draw;
    $("ed-props").hidden = !o && !dr;
    if (!o && !dr) return;
    var isText = !!o && o.t === "text", vec = !!o && (o.t === "shape" || o.t === "ink"), isField = !!o && o.t === "field";
    $("ed-req").hidden = !isField || !!dr;
    $("ed-who").hidden = !isField || !!dr;
    if (isField) {
      $("ed-req").setAttribute("aria-pressed", o.req ? "true" : "false");
      var wl = t("ed.who", { n: o.s || 1 });
      $("ed-who").lastChild.textContent = wl;
      setLabel($("ed-who"), t("ed.whoLabel", { n: o.s || 1 }));
    }
    var color = o ? o.color : dr.color, sw = o ? o.sw : dr.sw;
    $("ed-input").hidden = !isText || !!dr;
    $("ed-colors").hidden = !(isText || vec || dr);
    $("ed-widths").hidden = !((vec && !(o.t === "shape" && o.fill)) || dr);
    $("ed-fill").hidden = !(o && o.t === "shape" && (o.k === "rect" || o.k === "ellipse")) || !!dr;
    $("ed-unstroke").hidden = !dr;
    $("ed-unstroke").disabled = !(dr && dr.strokes.length);
    $("ed-all").hidden = $("ed-del").hidden = !o;
    var note = dr ? t("ed.drawHint") : o && isCover(o) ? t("ed.coverHint") : isField ? t("ed.fieldHint") : "";
    $("ed-note").hidden = !note;
    $("ed-note").textContent = note;
    if (isText && document.activeElement !== $("ed-input")) $("ed-input").value = o.text;
    [].forEach.call($("ed-colors").children, function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-color") === color ? "true" : "false");
    });
    var ws = dr ? (dr.op < 1 ? WIDTHS.marker : WIDTHS.pen) : widthSet(o), near = nearest(ws, sw);
    [].forEach.call($("ed-widths").children, function (b) {
      b.setAttribute("aria-pressed", Number(b.getAttribute("data-w")) === near ? "true" : "false");
    });
    if (o && o.t === "shape") $("ed-fill").setAttribute("aria-pressed", o.fill ? "true" : "false");
  }
  function nearest(list, v) {
    var best = 0;
    list.forEach(function (x, i) { if (Math.abs(x - v) < Math.abs(list[best] - v)) best = i; });
    return best;
  }

  // New additions go where they are most often wanted, upright on the
  // page as it shows now.
  function addOv(o, fx, fy) {
    var g = ed.g, list0 = edList();
    // not right on top of one already there
    for (var tries = 0; tries < 8; tries++) {
      var busy = list0.some(function (q) {
        var v = C.ovDisp(q, g.W, g.H, g.R);
        return Math.abs(v.fx - fx) < 0.03 && Math.abs(v.fy - fy) < 0.03;
      });
      if (!busy) break;
      fy = fy > 0.5 ? fy - 0.07 : fy + 0.07;
    }
    var at = C.ovAt(fx, fy, g.W, g.H, g.R);
    o.id = ovId(); o.cx = at.cx; o.cy = at.cy; o.A = g.R;
    var list = edList();
    if (list.length >= C.MAX_OV) return;
    list.push(o);
    touched();
    $("ed-layer").appendChild(ovEl(o));
    selectOv(o.id);
    return o;
  }
  function addSig() {
    pickSig(function (sig) {
      if (!ed) return;
      var g = ed.g, d = C.dispSize(g.W, g.H, g.R), S = Math.min(g.W, g.H);
      var w = 0.3, h = w * sig.h / sig.w;
      if (h > 0.15) { w *= 0.15 / h; h = 0.15; }
      // keep it inside the page width
      if (w * S > d[0] * 0.9) { var f = d[0] * 0.9 / (w * S); w *= f; h *= f; }
      addOv({ t: "img", src: sig.src, w: w, h: Math.max(0.005, h) }, 0.68, 0.84);
      focusOv(ed.sel);
    });
  }
  function addText(text, fs, fx, fy, focusInput) {
    var o = addOv({ t: "text", text: text, fs: fs, color: "black" }, fx, fy);
    if (o && focusInput) { var i = $("ed-input"); i.focus(); i.select(); }
    else if (o) focusOv(o.id);
  }
  // Shapes start in the middle of the page, red (a tick green): the
  // colour of a correction or a mark.
  function addShape(k) {
    showShapes(false);
    var sq = k === "check" || k === "cross", flat = k === "line" || k === "arrow";
    var o = addOv({ t: "shape", k: k, w: sq ? 0.07 : 0.3, h: sq ? 0.07 : flat ? 0 : 0.18,
                    color: k === "check" ? "green" : "red", sw: sq ? 0.008 : WIDTHS.shape[1], fill: false }, 0.5, 0.5);
    if (o) focusOv(o.id);
  }
  // A white box with no edge, to hide something on the page.
  function addCover() {
    var o = addOv({ t: "shape", k: "rect", w: 0.3, h: 0.06, color: "white", sw: 0, fill: true }, 0.5, 0.5);
    if (o) focusOv(o.id);
  }
  function showShapes(on) {
    $("ed-shapes").hidden = !on;
    $("ed-shape").setAttribute("aria-expanded", on ? "true" : "false");
    if (on) showFields(false);
  }
  // A place for the person asked to sign (signature requests): where
  // a signature usually goes, sized for what it holds.
  var FIELD_BOX = { sig: [0.32, 0.09, 0.7, 0.84], init: [0.12, 0.06, 0.88, 0.94], name: [0.32, 0.05, 0.7, 0.9],
                    date: [0.22, 0.045, 0.3, 0.9], text: [0.36, 0.05, 0.5, 0.5], check: [0.05, 0.05, 0.1, 0.5] };
  function showFields(on) {
    $("ed-fieldkinds").hidden = !on;
    $("ed-field").setAttribute("aria-expanded", on ? "true" : "false");
    if (on) { $("ed-shapes").hidden = true; $("ed-shape").setAttribute("aria-expanded", "false"); }
  }
  function addField(k) {
    showFields(false);
    var b = FIELD_BOX[k] || FIELD_BOX.sig;
    var o = addOv({ t: "field", k: k, w: b[0], h: b[1], req: k !== "text" && k !== "check" && k !== "init" }, b[2], b[3]);
    if (o) focusOv(o.id);
  }
  // A picture (a logo, a stamp, a photo) on the page: upright, at most
  // 1600 pixels on its long side, PNG when it has see-through parts,
  // else JPEG, made smaller until it fits.
  function addPic() {
    endDraw();
    pickImage(function (file) {
      picFromFile(file).then(function (pic) {
        if (!ed) return;
        var g = ed.g, d = C.dispSize(g.W, g.H, g.R), S = Math.min(g.W, g.H);
        var w = 0.4, h = w * pic.h / pic.w;
        if (h > 0.5) { w *= 0.5 / h; h = 0.5; }
        if (w * S > d[0] * 0.9) { var f = d[0] * 0.9 / (w * S); w *= f; h *= f; }
        var o = addOv({ t: "img", pic: true, src: pic.src, w: Math.max(0.01, w), h: Math.max(0.005, h) }, 0.5, 0.5);
        if (o) focusOv(o.id);
      }, function () { showToast(t("err.pic")); });
    });
  }
  function picFromFile(file) {
    return createImageBitmap(file).then(function (bmp) {
      var s0 = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      var cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(bmp.width * s0)); cv.height = Math.max(1, Math.round(bmp.height * s0));
      var ctx = cv.getContext("2d");
      ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      try { bmp.close(); } catch (e) {}
      var alpha = hasAlpha(ctx, cv.width, cv.height);
      for (var s = 1; s > 0.05; s *= 0.75) {
        var c2 = cv;
        if (s < 1) {
          c2 = document.createElement("canvas");
          c2.width = Math.max(1, Math.round(cv.width * s)); c2.height = Math.max(1, Math.round(cv.height * s));
          c2.getContext("2d").drawImage(cv, 0, 0, c2.width, c2.height);
        }
        var url = alpha ? c2.toDataURL("image/png") : c2.toDataURL("image/jpeg", 0.88);
        if (C.cleanOv({ t: "img", pic: true, src: url, w: 0.1, h: 0.1 })) return { src: url, w: c2.width, h: c2.height };
      }
      throw codeErr("img");
    });
  }

  // Pen and highlighter: strokes drawn on the page become one drawing
  // until the button is pressed again or the page changes. Strokes are
  // kept as fractions of the page as it shows, so a drawing is built
  // upright on the page as it shows now (A = its turn).
  function startDraw(kind) {
    if (ed.draw && ed.draw.kind === kind) { endDraw(); return; }
    endDraw();
    showShapes(false);
    var mk = kind === "marker";
    ed.draw = { kind: kind, op: mk ? 0.4 : 1, color: mk ? "yellow" : "blue",
                sw: mk ? WIDTHS.marker[1] : WIDTHS.pen[1], id: null, strokes: [], live: null };
    selectOv(null);
    $("ed-pen").setAttribute("aria-pressed", kind === "pen" ? "true" : "false");
    $("ed-marker").setAttribute("aria-pressed", mk ? "true" : "false");
    $("editor").classList.add("drawing");
    syncProps();
  }
  function endDraw() {
    if (!ed || !ed.draw) return;
    var id = ed.draw.id;
    ed.draw = null;
    $("ed-pen").setAttribute("aria-pressed", "false");
    $("ed-marker").setAttribute("aria-pressed", "false");
    $("editor").classList.remove("drawing");
    var lv = $("ed-layer").querySelector(".ov-live");
    if (lv) lv.remove();
    if (id && ovById(id)) selectOv(id); else syncProps();
  }
  // The drawing from the strokes so far: its box and its points.
  function inkFrom(dr) {
    var g = ed.g, d = C.dispSize(g.W, g.H, g.R), S = Math.min(g.W, g.H);
    var x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    dr.strokes.forEach(function (st) {
      for (var i = 0; i < st.length; i += 2) {
        x0 = Math.min(x0, st[i]); x1 = Math.max(x1, st[i]);
        y0 = Math.min(y0, st[i + 1]); y1 = Math.max(y1, st[i + 1]);
      }
    });
    var w = Math.max(0.002, (x1 - x0) * d[0] / S), h = Math.max(0.002, (y1 - y0) * d[1] / S);
    var bw = x1 - x0 || 1, bh = y1 - y0 || 1;
    var pts = dr.strokes.map(function (st) {
      var out = [];
      for (var i = 0; i < st.length; i += 2) out.push(x1 > x0 ? (st[i] - x0) / bw : 0.5, y1 > y0 ? (st[i + 1] - y0) / bh : 0.5);
      return out;
    });
    var at = C.ovAt((x0 + x1) / 2, (y0 + y1) / 2, g.W, g.H, g.R);
    return { t: "ink", w: w, h: h, pts: pts, color: dr.color, sw: dr.sw, op: dr.op, cx: at.cx, cy: at.cy, A: g.R };
  }
  // Put the drawing (made again from all its strokes) on the page.
  function placeInk() {
    var dr = ed.draw, list = edList();
    var old = dr.id ? ovById(dr.id) : null;
    if (!dr.strokes.length) {
      if (old) { list.splice(list.indexOf(old), 1); var n0 = ovNode(old.id); if (n0) n0.remove(); touched(); }
      dr.id = null;
      syncProps();
      return;
    }
    var c = C.cleanOv(inkFrom(dr));
    if (!c) return;
    if (old) {
      Object.assign(old, c, { id: old.id });
    } else {
      if (list.length >= C.MAX_OV) { dr.strokes = []; return; }
      c.id = ovId();
      list.push(c);
      dr.id = c.id;
      old = c;
    }
    touched();
    var n = ovNode(old.id), fresh = ovEl(old);
    if (n) n.replaceWith(fresh); else $("ed-layer").appendChild(fresh);
    syncProps();
  }
  function drawCount(dr) { return dr.strokes.reduce(function (a, st) { return a + st.length / 2; }, 0); }
  var drawing = null;     // { pid, r, pts } while a stroke is drawn
  function onDrawDown(e) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    var r = $("ed-page").getBoundingClientRect();
    drawing = { pid: e.pointerId, r: r, pts: [], lx: -99, ly: -99 };
    var lv = document.createElementNS(SVGNS, "svg");
    lv.setAttribute("class", "ov-live");
    lv.setAttribute("aria-hidden", "true");
    var pa = document.createElementNS(SVGNS, "path");
    pa.setAttribute("fill", "none");
    pa.setAttribute("stroke", CSS_COLOR[ed.draw.color]);
    pa.setAttribute("stroke-linecap", "round");
    pa.setAttribute("stroke-linejoin", "round");
    var g = ed.g, S = Math.min(g.W, g.H), k = ed.w / C.dispSize(g.W, g.H, g.R)[0];
    pa.setAttribute("stroke-width", String(ed.draw.sw * S * k));
    if (ed.draw.op < 1) pa.setAttribute("opacity", String(ed.draw.op));
    lv.appendChild(pa);
    $("ed-layer").appendChild(lv);
    drawing.path = pa;
    try { $("ed-layer").setPointerCapture(e.pointerId); } catch (x) {}
    drawPoint(e);
  }
  function drawPoint(e) {
    var dw = drawing, x = e.clientX - dw.r.left, y = e.clientY - dw.r.top;
    if (Math.hypot(x - dw.lx, y - dw.ly) < 2) return;
    dw.lx = x; dw.ly = y;
    dw.pts.push(Math.min(1, Math.max(0, x / dw.r.width)), Math.min(1, Math.max(0, y / dw.r.height)));
    var d = "";
    for (var i = 0; i < dw.pts.length; i += 2) d += (i ? " L " : "M ") + (dw.pts[i] * dw.r.width).toFixed(1) + " " + (dw.pts[i + 1] * dw.r.height).toFixed(1);
    if (dw.pts.length === 2) d += " l 0.01 0";
    dw.path.setAttribute("d", d);
  }
  function onDrawUp(e) {
    var dw = drawing;
    drawing = null;
    if (dw.path.parentNode) dw.path.parentNode.remove();
    if (!ed || !ed.draw || !dw.pts.length) return;
    var dr = ed.draw;
    // a full drawing starts a new one
    if (dr.strokes.length >= C.MAX_STROKES || drawCount(dr) + dw.pts.length / 2 > C.MAX_INK) { dr.id = null; dr.strokes = []; }
    dr.strokes.push(dw.pts.slice(0, C.MAX_INK * 2));
    placeInk();
  }
  function unstroke() {
    if (!ed || !ed.draw || !ed.draw.strokes.length) return;
    ed.draw.strokes.pop();
    placeInk();
  }

  function today() {
    try { return new Date().toLocaleDateString(LOC); }
    catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  function focusOv(id) { var n = id && ovNode(id); if (n) n.focus({ preventScroll: true }); }
  function removeOv(id) {
    var list = edList(), i = list.map(function (o) { return o.id; }).indexOf(id);
    if (i === -1) return;
    list.splice(i, 1);
    touched();
    var n = ovNode(id);
    if (n) n.remove();
    ed.sel = null;
    syncProps();
    $("ed-sig").focus();
  }
  // The same addition, at the same place of the page as it shows, on
  // every other page of the list (each page's own turn and size).
  function ovToAll(id) {
    var o = ovById(id), g = ed.g;
    if (!o) return;
    var v = C.ovDisp(o, g.W, g.H, g.R), n = 0;
    ed.keys.forEach(function (k, i) {
      if (i === ed.at) return;
      var q = pages[indexOf(k)], gq = q && geomOf(q);
      if (!gq || ed.ov[k].length >= C.MAX_OV) return;
      var at = C.ovAt(v.fx, v.fy, gq.W, gq.H, gq.R), c = Object.assign({}, o);
      c.id = ovId(); c.cx = at.cx; c.cy = at.cy; c.A = C.normRot(gq.R - v.turn);
      ed.ov[k].push(c);
      ed.changed[k] = true;
      n++;
    });
    showToast(tn("toast.allPages", n));
  }

  // Drag to move, drag the corner to resize (both sides kept in step).
  var ovDrag = null;
  function onOvDown(e) {
    if (ed && ed.draw) { onDrawDown(e); return; }
    var n = e.target.closest && e.target.closest(".ov");
    if (!n) { if (e.target === $("ed-layer")) selectOv(null); return; }
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    var id = n.getAttribute("data-id"), o = ovById(id);
    if (!o) return;
    selectOv(id);
    n.focus({ preventScroll: true });
    var r = $("ed-page").getBoundingClientRect(), g = ed.g, v = C.ovDisp(o, g.W, g.H, g.R);
    var cx = r.left + v.fx * r.width, cy = r.top + v.fy * r.height;
    var hd = e.target.closest(".ov-h");
    ovDrag = { id: id, pid: e.pointerId, x: e.clientX, y: e.clientY, fx: v.fx, fy: v.fy, r: r,
               resize: !!hd, cx: cx, cy: cy, turn: v.turn * Math.PI / 180,
               u: Math.min(g.W, g.H) * r.width / C.dispSize(g.W, g.H, g.R)[0],
               end: hd ? hd.getAttribute("data-end") : null,
               d0: Math.max(4, Math.hypot(e.clientX - cx, e.clientY - cy)), w: o.w, h: o.h, fs: o.fs };
    try { n.setPointerCapture(e.pointerId); } catch (x) {}
  }
  function onOvMove(e) {
    if (drawing && e.pointerId === drawing.pid) { e.preventDefault(); drawPoint(e); return; }
    if (!ovDrag || e.pointerId !== ovDrag.pid || !ed) return;
    e.preventDefault();
    var o = ovById(ovDrag.id), n = ovNode(ovDrag.id), g = ed.g;
    if (!o || !n) return;
    if (ovDrag.resize && (o.t === "shape" || o.t === "field")) {
      reshape(o, ovDrag, e.clientX, e.clientY);
    } else if (ovDrag.resize) {
      var f = Math.max(0.1, Math.min(10, Math.hypot(e.clientX - ovDrag.cx, e.clientY - ovDrag.cy) / ovDrag.d0));
      if (o.t === "img" || o.t === "ink") {
        scaleBox(o, ovDrag.w * f, ovDrag.h * f);
      } else {
        o.fs = C.cleanOv({ t: "text", text: "x", fs: ovDrag.fs * f }).fs;
      }
    } else {
      var at = C.ovAt(ovDrag.fx + (e.clientX - ovDrag.x) / ovDrag.r.width,
                      ovDrag.fy + (e.clientY - ovDrag.y) / ovDrag.r.height, g.W, g.H, g.R);
      o.cx = at.cx; o.cy = at.cy;
    }
    touched();
    placeOv(n, o);
  }
  function onOvUp(e) {
    if (drawing && e.pointerId === drawing.pid) { onDrawUp(e); return; }
    if (ovDrag && e.pointerId === ovDrag.pid) ovDrag = null;
  }
  // A new size for a picture or a drawing, its shape kept (nothing
  // changes when one side would leave the allowed range).
  function scaleBox(o, w, h) {
    var c = C.cleanOv(o.t === "ink" ? { t: "ink", w: w, h: h, pts: [[0, 0]] } : { t: "img", pic: o.pic, src: o.src, w: w, h: h });
    if (c && Math.abs(c.w / c.h - w / h) < 0.01 * (w / h)) { o.w = c.w; o.h = c.h; }
  }
  // Dragging a shape's corner keeps the opposite corner where it is;
  // dragging one end of a line or arrow keeps the other end. Points
  // on screen ↔ the shape's own (unturned) axes: turned by dr.turn.
  function reshape(o, dr, px, py) {
    var cs = Math.cos(dr.turn), sn = Math.sin(dr.turn), u = dr.u;
    function toScreen(x, y) { return [x * cs - y * sn, x * sn + y * cs]; }
    function toOwn(x, y) { return [x * cs + y * sn, -x * sn + y * cs]; }
    var a, v, line = isLine(o);
    if (line && dr.end === "0") {
      a = toScreen(dr.w * u / 2, dr.h * u / 2);                 // the end stays
      a = [dr.cx + a[0], dr.cy + a[1]];
      v = toOwn(a[0] - px, a[1] - py);
    } else {
      a = toScreen(-dr.w * u / 2, -dr.h * u / 2);               // the start / top-left corner stays
      a = [dr.cx + a[0], dr.cy + a[1]];
      v = toOwn(px - a[0], py - a[1]);
    }
    var w = v[0] / u, h = v[1] / u;
    if (!line) { w = Math.max(0.01, w); h = Math.max(0.01, h); }
    var c = o.t === "field" ? C.cleanOv({ t: "field", k: o.k, w: w, h: h })
          : C.cleanOv({ t: "shape", k: o.k, w: w || 0.01, h: h, fill: o.fill, sw: o.sw, color: o.color });
    o.w = c.w; o.h = c.h;
    var m = toScreen(o.w * u / 2, o.h * u / 2), sx, sy;
    if (line && dr.end === "0") { sx = a[0] - m[0]; sy = a[1] - m[1]; } else { sx = a[0] + m[0]; sy = a[1] + m[1]; }
    var g = ed.g, at = C.ovAt((sx - dr.r.left) / dr.r.width, (sy - dr.r.top) / dr.r.height, g.W, g.H, g.R);
    o.cx = at.cx; o.cy = at.cy;
  }
  // Arrows move the chosen addition (Shift: further); + and - resize.
  function edKey(e) {
    if (!$("modal-veil").hidden) return false;
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.key === "Escape") {
      e.preventDefault();
      if (ed.draw) { endDraw(); return true; }
      if (!$("ed-shapes").hidden) { showShapes(false); $("ed-shape").focus(); return true; }
      if (!$("ed-fieldkinds").hidden) { showFields(false); $("ed-field").focus(); return true; }
      if (ed.sel && !typing) { var id = ed.sel; selectOv(null); focusOv(id); } else cancelEditor();
      return true;
    }
    if (e.key === "Tab") { trapIn($("editor"), e); return true; }
    if (typing) return true;
    var o = ed.sel ? ovById(ed.sel) : null, g = ed.g;
    if (e.key === "PageUp") { e.preventDefault(); edGo(-1); return true; }
    if (e.key === "PageDown") { e.preventDefault(); edGo(1); return true; }
    if (!o) return true;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeOv(o.id); return true; }
    var step = e.shiftKey ? 0.05 : 0.005, dx = 0, dy = 0;
    if (e.key === "ArrowLeft") dx = -step; else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step; else if (e.key === "ArrowDown") dy = step;
    var grow = e.key === "+" || e.key === "=" ? 1.1 : e.key === "-" ? 1 / 1.1 : 0;
    if (!dx && !dy && !grow) return true;
    e.preventDefault();
    if (grow) {
      if (o.t === "img" || o.t === "ink") scaleBox(o, o.w * grow, o.h * grow);
      else if (o.t === "shape" || o.t === "field") {
        var c = C.cleanOv({ t: o.t, k: o.k, w: o.w * grow, h: o.h * grow, fill: o.fill, sw: o.sw });
        o.w = c.w; o.h = c.h;
      } else o.fs = C.cleanOv({ t: "text", text: "x", fs: o.fs * grow }).fs;
    } else {
      var v = C.ovDisp(o, g.W, g.H, g.R), at = C.ovAt(v.fx + dx, v.fy + dy, g.W, g.H, g.R);
      o.cx = at.cx; o.cy = at.cy;
    }
    touched();
    placeOv(ovNode(o.id), o);
    return true;
  }

  // ---------- 7c. Signatures: the library and making one ----------
  function loadSigs() {
    try { return C.readSigs(JSON.parse(localStorage.getItem(C.SIGS_KEY) || "[]")); } catch (e) { return []; }
  }
  function storeSigs(list) {
    try { localStorage.setItem(C.SIGS_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  // The saved signatures to choose from; OK makes a new one.
  function pickSig(onPick) {
    var sigs = loadSigs();
    if (!sigs.length) { makeSig(onPick); return; }
    var body = el("div", "form");
    body.appendChild(el("p", "hint small", t("sig.pick")));
    var grid = el("div", "sig-grid");
    sigs.forEach(function (sg, i) {
      var cell = el("div", "sig-cell");
      var b = el("button", "sig-pick");
      b.type = "button";
      setLabel(b, t("sig.saved", { n: i + 1 }));
      var im = document.createElement("img");
      im.src = sg.src; im.alt = "";
      b.appendChild(im);
      b.addEventListener("click", function () { closeModal(); onPick(sg); });
      var del = el("button", "icon-btn sig-del");
      del.type = "button";
      del.innerHTML = ICON.del;
      setLabel(del, t("sig.delete"));
      del.addEventListener("click", function () {
        storeSigs(C.removeSig(loadSigs(), sg.id));
        cell.remove();
        if (!grid.children.length) { closeModal(); makeSig(onPick); }
        else grid.querySelector(".sig-pick").focus();
      });
      cell.appendChild(b);
      cell.appendChild(del);
      grid.appendChild(cell);
    });
    body.appendChild(grid);
    body.appendChild(el("p", "hint small", t("sig.local")));
    openModal(t("sig.title"), body, t("sig.new"), function () { closeModal(); makeSig(onPick); });
  }

  // Make one: draw it, type it (Noto Serif Italic) or take a photo of
  // it on paper (the paper turns see-through). The result is cropped
  // to the ink and kept as a PNG.
  var PAD_W = 900, PAD_H = 300;
  var INK = { black: [18, 18, 23], blue: [26, 59, 153] };
  function makeSig(onPick) {
    var body = el("div", "form sig-make");
    var how = el("fieldset", "seg seg-row");
    how.appendChild(el("legend", "field-l", t("sig.how")));
    ["draw", "type", "photo"].forEach(function (m, i) { how.appendChild(radio("sig-how", m, t("sig." + m), i === 0)); });
    body.appendChild(how);
    var ink = el("fieldset", "seg seg-row");
    ink.appendChild(el("legend", "field-l", t("sig.ink")));
    ink.appendChild(radio("sig-ink", "black", t("color.black"), true));
    ink.appendChild(radio("sig-ink", "blue", t("color.blue"), false));
    body.appendChild(ink);

    var pad = document.createElement("canvas");
    pad.width = PAD_W; pad.height = PAD_H; pad.className = "sig-pad";
    pad.setAttribute("role", "img");
    pad.setAttribute("aria-label", t("sig.pad"));
    var hint = el("p", "hint small", t("sig.drawHint"));
    var again = el("button", "btn small", t("sig.clearPad"));
    again.type = "button";
    var name = textIn("", 60);
    var nameField = field(t("sig.name"), name);
    var photoBtn = el("button", "btn small", t("sig.photoBtn"));
    photoBtn.type = "button";
    var padRow = el("div", "sig-row");
    padRow.appendChild(again);
    padRow.appendChild(photoBtn);
    body.appendChild(nameField);
    body.appendChild(pad);
    body.appendChild(hint);
    body.appendChild(padRow);
    var keep = check(t("sig.keep"), true);
    body.appendChild(keep.row);
    body.appendChild(el("p", "hint small", t("sig.local")));

    var ctx = pad.getContext("2d");
    var drawn = false, photo = null, mode = "draw";
    function inkRgb() { return INK[radioVal(body, "sig-ink")] || INK.black; }
    function inkCss() { var c = inkRgb(); return "rgb(" + c.join(",") + ")"; }
    function clearPad() { ctx.clearRect(0, 0, PAD_W, PAD_H); drawn = false; }
    function typed() {
      clearPad();
      var txt = name.value.trim();
      if (!txt) return;
      var size = 150;
      ctx.font = "italic " + size + 'px "ScanPdfSig", "Noto Serif", serif';
      var w = ctx.measureText(txt).width;
      if (w > PAD_W - 60) { size = Math.max(20, size * (PAD_W - 60) / w); ctx.font = "italic " + size + 'px "ScanPdfSig", "Noto Serif", serif'; }
      ctx.fillStyle = inkCss();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, PAD_W / 2, PAD_H / 2);
      drawn = true;
    }
    function showPhoto() {
      clearPad();
      if (!photo) return;
      var s = Math.min(PAD_W / photo.width, PAD_H / photo.height);
      var w = photo.width * s, h = photo.height * s;
      // the ink in the chosen colour
      var c2 = document.createElement("canvas");
      c2.width = photo.width; c2.height = photo.height;
      var x2 = c2.getContext("2d");
      x2.drawImage(photo, 0, 0);
      x2.globalCompositeOperation = "source-in";
      x2.fillStyle = inkCss();
      x2.fillRect(0, 0, c2.width, c2.height);
      ctx.drawImage(c2, (PAD_W - w) / 2, (PAD_H - h) / 2, w, h);
      drawn = true;
    }
    function setMode() {
      mode = radioVal(body, "sig-how") || "draw";
      nameField.hidden = mode !== "type";
      again.hidden = mode !== "draw";
      photoBtn.hidden = mode !== "photo";
      hint.textContent = mode === "photo" ? t("sig.photoHint") : mode === "draw" ? t("sig.drawHint") : "";
      hint.hidden = mode === "type";
      pad.classList.toggle("drawable", mode === "draw");
      if (mode === "type") {
        var go = function () { typed(); };
        try { document.fonts.load('italic 150px "ScanPdfSig"').then(go, go); } catch (e) { go(); }
        setTimeout(function () { name.focus(); }, 0);
      } else if (mode === "photo") showPhoto();
      else clearPad();
    }
    [].forEach.call(body.querySelectorAll('input[name="sig-how"]'), function (r) { r.addEventListener("change", setMode); });
    [].forEach.call(body.querySelectorAll('input[name="sig-ink"]'), function (r) {
      r.addEventListener("change", function () {
        if (mode === "type") typed();
        else if (mode === "photo") showPhoto();
        else recolor();
      });
    });
    function recolor() {
      if (!drawn) return;
      ctx.save();
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = inkCss();
      ctx.fillRect(0, 0, PAD_W, PAD_H);
      ctx.restore();
    }
    name.addEventListener("input", typed);
    again.addEventListener("click", clearPad);
    photoBtn.addEventListener("click", function () {
      pickImage(function (file) {
        sigFromPhoto(file).then(function (cv) {
          if (!cv) { showToast(t("sig.photoBad")); return; }
          photo = cv;
          showPhoto();
        }, function () { showToast(t("sig.photoBad")); });
      });
    });

    // Drawing: smooth strokes, a little thinner when the pen moves fast.
    var last = null, pid = null;
    function padPt(e) {
      var r = pad.getBoundingClientRect();
      return { x: (e.clientX - r.left) * PAD_W / r.width, y: (e.clientY - r.top) * PAD_H / r.height, t: e.timeStamp };
    }
    pad.addEventListener("pointerdown", function (e) {
      if (mode !== "draw") return;
      e.preventDefault();
      pid = e.pointerId;
      try { pad.setPointerCapture(pid); } catch (x) {}
      last = padPt(e);
      ctx.fillStyle = inkCss();
      ctx.beginPath(); ctx.arc(last.x, last.y, 4, 0, Math.PI * 2); ctx.fill();
      drawn = true;
    });
    pad.addEventListener("pointermove", function (e) {
      if (mode !== "draw" || e.pointerId !== pid || !last) return;
      e.preventDefault();
      var pt = padPt(e), dist = Math.hypot(pt.x - last.x, pt.y - last.y);
      if (dist < 1.5) return;
      var speed = dist / Math.max(1, pt.t - last.t);
      ctx.strokeStyle = inkCss();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(5, Math.min(10, 10 - speed * 2));
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.quadraticCurveTo(last.x, last.y, (last.x + pt.x) / 2, (last.y + pt.y) / 2);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      last = pt;
    });
    function penUp(e) { if (e.pointerId === pid) { pid = null; last = null; } }
    pad.addEventListener("pointerup", penUp);
    pad.addEventListener("pointercancel", penUp);

    openModal(t("sig.make"), body, t("btn.use"), function () {
      var sig = drawn ? sigFromCanvas(pad) : null;
      if (!sig) { showToast(t("sig.empty")); return; }
      if (keep.box.checked) storeSigs(C.addSig(loadSigs(), sig));
      closeModal();
      onPick(sig);
    });
    setMode();
  }

  function pickImage(cb) {
    var acc = C.IMAGE_EXT.join(",") + ",image/*";
    var dlg = dialogHost();
    if (dlg && typeof dlg.openFiles === "function") {
      dlg.openFiles(acc).then(function (files) { if (files && files[0]) cb(files[0]); });
      return;
    }
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = acc;
    inp.addEventListener("change", function () { if (inp.files && inp.files[0]) cb(inp.files[0]); });
    inp.click();
  }
  // A photo of a signature → a canvas of see-through ink, cropped.
  function sigFromPhoto(file) {
    return createImageBitmap(file).then(function (bmp) {
      var s = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
      var w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      var x = cv.getContext("2d");
      x.drawImage(bmp, 0, 0, w, h);
      try { bmp.close(); } catch (e) {}
      var img = x.getImageData(0, 0, w, h);
      C.inkFromPhoto(img.data, INK.black);
      x.putImageData(img, 0, 0);
      return crop(cv, 6);
    });
  }
  // The ink of a canvas, cropped (null when there is none).
  function crop(cv, pad) {
    var x = cv.getContext("2d"), d = x.getImageData(0, 0, cv.width, cv.height);
    var b = C.inkBox(d.data, cv.width, cv.height, pad, 20);
    if (!b || b.w < 4 || b.h < 4) return null;
    var out = document.createElement("canvas");
    out.width = b.w; out.height = b.h;
    out.getContext("2d").drawImage(cv, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
    return out;
  }
  function sigFromCanvas(pad) {
    var cv = crop(pad, 8);
    if (!cv) return null;
    // within the size a saved signature may have
    for (var s = 1; s > 0.1; s *= 0.75) {
      var c2 = cv;
      if (s < 1) {
        c2 = document.createElement("canvas");
        c2.width = Math.max(4, Math.round(cv.width * s)); c2.height = Math.max(4, Math.round(cv.height * s));
        c2.getContext("2d").drawImage(cv, 0, 0, c2.width, c2.height);
      }
      var url = c2.toDataURL("image/png");
      var sig = C.readSigs([{ id: "g" + Date.now().toString(36), src: url, w: c2.width, h: c2.height }])[0];
      if (sig) return sig;
    }
    return null;
  }

  // ---------- 7d. Camera scan ----------
  // Camera (rear, torch when it has one) or photos → find the page
  // (scan.js) → straighten it → a look (Document, Grey, Black & white,
  // Photo) → kept pages in a strip → Add: they join the list as
  // pictures marked `scan` (their own shape, no margin). The camera
  // stops whenever the scanner closes. Nothing is stored.
  var SC = window.ScanPdfScan;
  var sc = null;   // { stream, track, torch, pages: [], cur, queue, hist, timer, view, cool }
  var MAX_RAW_SIDE = 4000;

  // device: a scanner on this computer through orOS Bridge (section 7d2)
  // instead of the camera; the rest (strip, corners, looks) is shared.
  function openScanner(device) {
    if (!SC || sc) return;
    device = device === true;
    sc = { pages: [], cur: null, queue: [], hist: [], view: "cam", back: document.activeElement, cool: 0, device: device };
    $("scanner").hidden = false;
    document.body.classList.add("editing");
    try { $("sc-auto").checked = localStorage.getItem("oros-scanpdf-auto") !== "0"; } catch (e) {}
    $("sc-title").textContent = t(device ? "dv.title" : "sc.title");
    $("sc-camstage").hidden = device;
    document.querySelector(".sc-shootbar").hidden = device;
    $("sc-dev").hidden = !device;
    $("sc-devbar").hidden = !device;
    scView("cam");
    renderStrip();
    if (device) { devOpen(); return; }
    startCamera();
    setTimeout(function () { $("sc-shoot").focus(); }, 0);
  }
  // the first control of the scanner's main view
  function focusHome() { (sc && sc.device ? devFocus() : $("sc-shoot")).focus(); }
  function closeScanner(add) {
    if (!sc) return;
    var s0 = sc;
    sc = null;
    stopCamera(s0);
    if (s0.device) devClose();
    $("scanner").hidden = true;
    document.body.classList.remove("editing");
    $("sc-strip").textContent = "";
    if (add && s0.pages.length) {
      var before = pages.length;
      addBlobs(s0.pages.map(function (pg, i) {
        return { name: t("sc.name", { n: srcOrder.length + i + 1 }), blob: pg.blob, scan: true };
      })).then(function () {
        // "Read the text after scanning" (a scanner on this computer)
        if (s0.device && devPrefs().read && pages.length > before) {
          var list = pages.slice(before);
          readPages(list, prefs.ocr).then(function (r) {
            if (r.stopped) showToast(tn("ocr.stopped", r.read));
          }, function () { showToast(t("ocr.err")); });
        }
      });
    }
    if (s0.back && s0.back.isConnected && s0.back.focus) { try { s0.back.focus({ preventScroll: true }); } catch (e) {} }
  }
  function leaveScanner() {
    if (!sc) return;
    if (!sc.pages.length) { closeScanner(false); return; }
    openModal(t("sc.leaveTitle"), el("p", "", t("sc.leaveBody")), t("sc.leave"), function () {
      closeModal();
      closeScanner(false);
    }, true);
  }
  function scView(v) {
    sc.view = v;
    ["cam", "adjust", "review"].forEach(function (k) { $("sc-" + k).hidden = k !== v; });
    $("sc-done").hidden = !sc.pages.length;
    $("sc-done").textContent = tn("sc.done", sc.pages.length);
    if (v === "cam") detectSoon();
  }

  // --- the camera ---
  function startCamera() {
    var md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== "function") { camMsg("sc.nocam"); return; }
    md.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(function (stream) {
        if (!sc) { stream.getTracks().forEach(function (tr) { tr.stop(); }); return; }
        sc.stream = stream;
        sc.track = stream.getVideoTracks()[0];
        var v = $("sc-video");
        v.srcObject = stream;
        var pl = v.play();
        if (pl && pl.then) pl.then(null, function () {});
        var caps = {};
        try { caps = sc.track.getCapabilities ? sc.track.getCapabilities() : {}; } catch (e) {}
        $("sc-torch").hidden = !caps.torch;
        $("sc-msg").hidden = true;
        $("sc-shoot").disabled = false;
        tip("sc.find");
        detectSoon();
      }, function (e) {
        camMsg(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "sc.denied" : "sc.nocam");
      });
  }
  function stopCamera(s0) {
    s0 = s0 || sc;
    if (!s0) return;
    clearTimeout(s0.timer);
    if (s0.stream) s0.stream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) {} });
    s0.stream = null; s0.track = null;
    var v = $("sc-video");
    try { v.pause(); } catch (e) {}
    v.srcObject = null;
    clearOutline();
  }
  function camMsg(key) {
    $("sc-msg-text").textContent = t(key);
    $("sc-msg").hidden = false;
    $("sc-shoot").disabled = true;
    $("sc-auto-l").hidden = true;
    tip(null);
  }
  function tip(key) { $("sc-tip").textContent = key ? t(key) : ""; $("sc-tip").hidden = !key; }
  function setTorch(on) {
    if (!sc || !sc.track) return;
    sc.track.applyConstraints({ advanced: [{ torch: on }] }).then(function () {
      sc.torch = on;
      $("sc-torch").classList.toggle("on", on);
      setLabel($("sc-torch"), t(on ? "sc.torchOff" : "sc.torchOn"));
    }, function () {});
  }

  // The video as it shows: the box it fills inside the stage (contain).
  function videoBox() {
    var v = $("sc-video"), st = $("sc-camstage"), vw = v.videoWidth, vh = v.videoHeight;
    var W = st.clientWidth, H = st.clientHeight;
    if (!vw || !vh) return null;
    var k = Math.min(W / vw, H / vh);
    return { x: (W - vw * k) / 2, y: (H - vh * k) / 2, w: vw * k, h: vh * k };
  }
  var detCanvas = null;
  function smallFrame(src, sw, sh) {
    var k = SC.DETECT_SIDE / Math.max(sw, sh);
    if (!detCanvas) detCanvas = document.createElement("canvas");
    detCanvas.width = Math.max(1, Math.round(sw * k)); detCanvas.height = Math.max(1, Math.round(sh * k));
    var x = detCanvas.getContext("2d", { willReadFrequently: true });
    x.drawImage(src, 0, 0, detCanvas.width, detCanvas.height);
    return x.getImageData(0, 0, detCanvas.width, detCanvas.height);
  }
  // Find the page about six times a second; draw its outline; when Auto
  // is on and the outline holds still, take the picture.
  function detectSoon() {
    if (!sc) return;
    clearTimeout(sc.timer);
    sc.timer = setTimeout(detectTick, 160);
  }
  function detectTick() {
    if (!sc || sc.view !== "cam" || !sc.stream) return;
    var v = $("sc-video");
    if (v.readyState >= 2 && v.videoWidth) {
      var img = smallFrame(v, v.videoWidth, v.videoHeight), r = null;
      try { r = SC.detectQuad(img); } catch (e) { r = null; }
      var q = r && r.area > 0.15 ? r.quad.map(function (p) { return [p[0] / img.width, p[1] / img.height]; }) : null;
      sc.hist.push(q);
      if (sc.hist.length > 10) sc.hist.shift();
      drawOutline(q);
      var auto = $("sc-auto").checked;
      if (q && auto && Date.now() > sc.cool && SC.steady(sc.hist, 7, 0.018)) { capture(); return; }
      tip(q ? (auto ? "sc.hold" : null) : "sc.find");
    }
    detectSoon();
  }
  function drawOutline(q) {
    var cv = $("sc-outline"), st = $("sc-camstage"), b = videoBox();
    cv.width = st.clientWidth; cv.height = st.clientHeight;
    var x = cv.getContext("2d");
    x.clearRect(0, 0, cv.width, cv.height);
    if (!q || !b) return;
    x.beginPath();
    q.forEach(function (p, i) { var px = b.x + p[0] * b.w, py = b.y + p[1] * b.h; if (i) x.lineTo(px, py); else x.moveTo(px, py); });
    x.closePath();
    x.fillStyle = "rgba(212, 175, 55, 0.18)";
    x.fill();
    x.lineWidth = 3;
    x.strokeStyle = "#d4af37";
    x.stroke();
  }
  function clearOutline() { var cv = $("sc-outline"); cv.getContext("2d").clearRect(0, 0, cv.width, cv.height); }

  function capture() {
    if (!sc || !sc.stream) return;
    var v = $("sc-video");
    if (!v.videoWidth) return;
    clearTimeout(sc.timer);
    var last = sc.hist[sc.hist.length - 1] || null;
    var k = Math.min(1, MAX_RAW_SIDE / Math.max(v.videoWidth, v.videoHeight));
    var cv = document.createElement("canvas");
    cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
    cv.getContext("2d").drawImage(v, 0, 0, cv.width, cv.height);
    sc.hist = [];
    $("scanner").classList.add("flash");
    setTimeout(function () { $("scanner").classList.remove("flash"); }, 180);
    newShot({ canvas: cv, quad: last, retake: sc.retake });
  }

  // --- photos ---
  function pickPhotos() {
    var acc = C.IMAGE_EXT.join(",") + ",image/*";
    var dlg = dialogHost();
    function got(files) {
      var list = [].slice.call(files || []).filter(function (f) { return C.kindOf(f.name, f.type) === "image"; });
      if (!list.length || !sc) return;
      sc.queue = sc.queue.concat(list);
      if (sc.view === "cam") nextPhoto();
    }
    if (dlg && typeof dlg.openFiles === "function") { dlg.openFiles(acc).then(got); return; }
    var inp = document.createElement("input");
    inp.type = "file"; inp.multiple = true; inp.accept = acc;
    inp.addEventListener("change", function () { got(inp.files); });
    inp.click();
  }
  function nextPhoto() {
    if (!sc || !sc.queue.length) return false;
    var f = sc.queue.shift();
    clearTimeout(sc.timer);
    createImageBitmap(f).then(function (bmp) {
      var k = Math.min(1, MAX_RAW_SIDE / Math.max(bmp.width, bmp.height));
      var cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      try { bmp.close(); } catch (e) {}
      var img = smallFrame(cv, cv.width, cv.height), r = null;
      try { r = SC.detectQuad(img); } catch (e) {}
      var q = r ? r.quad.map(function (p) { return [p[0] / img.width, p[1] / img.height]; }) : null;
      newShot({ canvas: cv, quad: q, photo: true });
    }, function () {
      showToast(t("sc.bad"));
      if (!nextPhoto() && sc) scView("cam");
    });
    return true;
  }

  // --- one page: corners, look, turn ---
  // shot: { canvas (the picture), quad (fractions) | null, filter, rot,
  //         warped (ImageData, straightened, before the look) }
  function newShot(sh) {
    sh.filter = sh.filter || "color";
    sh.rot = 0;
    sc.cur = sh;
    sc.edit = typeof sh.retake === "number" ? sh.retake : null;
    sc.retake = null;
    if (!sh.quad) {
      // nothing found: the corners first, from the whole picture
      sh.quad = SC.fullQuad(1, 1, 0.04);
      openAdjust();
      return;
    }
    straighten().then(openReview);
  }
  function straighten() {
    var sh = sc.cur, cv = sh.canvas, W = cv.width, H = cv.height;
    if (sh.device && isWhole(sh.quad)) {
      sh.warped = cv.getContext("2d").getImageData(0, 0, W, H);
      return Promise.resolve();
    }
    showBusy(t("sc.working"));
    return new Promise(function (res) { setTimeout(res, 30); }).then(function () {
      var q = SC.scaleQuad(sh.quad, W, H), size = SC.outSize(q);
      var src = cv.getContext("2d").getImageData(0, 0, W, H);
      var ctx = cv.getContext("2d");
      sh.warped = SC.warp(src, q, size[0], size[1], function (w, h) { return ctx.createImageData(w, h); });
      hideBusy();
    });
  }
  // The page with its look and turn, on a new canvas.
  function shotCanvas(sh) {
    var w = sh.warped, tmp = document.createElement("canvas"), x = tmp.getContext("2d");
    var img = x.createImageData(w.width, w.height);
    img.data.set(w.data);
    SC.filter(img, sh.filter);
    var r = ((sh.rot % 4) + 4) % 4;
    for (var i = 0; i < r; i++) img = SC.rotate90(img, 1, function (a, b) { return x.createImageData(a, b); });
    tmp.width = img.width; tmp.height = img.height;
    x.putImageData(img, 0, 0);
    return tmp;
  }
  function openReview() {
    if (!sc) return;
    scView("review");
    $("sc-del").hidden = sc.edit === null;
    renderFilters();
    drawReview();
    setTimeout(function () { $("sc-keep").focus(); }, 0);
  }
  function drawReview() {
    var sh = sc.cur, out = shotCanvas(sh), cv = $("sc-result"), st = $("sc-revstage");
    var k = Math.min((st.clientWidth - 16) / out.width, (st.clientHeight - 16) / out.height, 1);
    cv.width = out.width; cv.height = out.height;
    cv.style.width = Math.round(out.width * k) + "px"; cv.style.height = Math.round(out.height * k) + "px";
    cv.getContext("2d").drawImage(out, 0, 0);
    sh.out = out;
  }
  function renderFilters() {
    var box = $("sc-filters");
    box.textContent = "";
    box.setAttribute("aria-label", t("sc.filter"));
    SC.FILTERS.forEach(function (f) {
      var b = el("button", "chip", t("sc.f." + f));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", sc.cur.filter === f ? "true" : "false");
      b.tabIndex = sc.cur.filter === f ? 0 : -1;
      b.addEventListener("click", function () { sc.cur.filter = f; renderFilters(); drawReview(); box.querySelector('[aria-checked="true"]').focus(); });
      box.appendChild(b);
    });
  }
  function keepShot() {
    var sh = sc.cur, out = sh.out || shotCanvas(sh);
    showBusy(t("busy.save"));
    out.toBlob(function (blob) {
      hideBusy();
      if (!sc || !blob) return;
      var pg = { blob: blob, shot: sh, thumb: thumbCanvas(out) };
      // a kept page holds only compressed pictures (the full-size
      // canvases are let go); looking at it again decodes them
      sh.canvas.toBlob(function (raw) { sh.raw = raw; }, "image/jpeg", 0.92);
      var n;
      if (sc.edit !== null && sc.pages[sc.edit]) { sc.pages[sc.edit] = pg; n = sc.edit + 1; }
      else { sc.pages.push(pg); n = sc.pages.length; }
      sc.cur = null; sc.edit = null;
      sc.pages.forEach(function (p) { if (p !== pg) dropBig(p.shot); });
      renderStrip();
      say(t("sc.kept", { n: n }));
      sc.cool = Date.now() + 1500;
      if (!nextPhoto()) { scView("cam"); focusHome(); }
    }, "image/jpeg", sh.filter === "photo" ? 0.88 : 0.85);
  }
  function thumbCanvas(cv) {
    var k = 120 / Math.max(cv.width, cv.height), out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(cv.width * k)); out.height = Math.max(1, Math.round(cv.height * k));
    out.getContext("2d").drawImage(cv, 0, 0, out.width, out.height);
    return out;
  }
  function renderStrip() {
    var ul = $("sc-strip");
    ul.textContent = "";
    ul.hidden = !sc.pages.length;
    sc.pages.forEach(function (pg, i) {
      var li = el("li"), b = el("button", "sc-thumb");
      b.type = "button";
      setLabel(b, t("sc.page", { n: i + 1 }));
      b.appendChild(pg.thumb);
      b.appendChild(el("span", "sc-num", String(i + 1)));
      b.addEventListener("click", function () {
        // look at it again: corners, look, turn, or delete
        clearTimeout(sc.timer);
        reopenShot(pg.shot).then(function () { sc.cur = pg.shot; sc.edit = i; openReview(); },
                                 function () { showToast(t("sc.bad")); });
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
    $("sc-done").hidden = !sc.pages.length;
    $("sc-done").textContent = tn("sc.done", sc.pages.length);
    var last = ul.lastChild;
    if (last && last.scrollIntoView) last.scrollIntoView({ inline: "end", block: "nearest" });
  }
  // Let go of the big canvases of the kept pages; bring them back on demand.
  function dropBig(sh) { if (sh.raw) { sh.canvas = null; sh.warped = null; sh.out = null; } }
  function reopenShot(sh) {
    if (sh.canvas && sh.warped) return Promise.resolve();
    return createImageBitmap(sh.raw).then(function (bmp) {
      var cv = document.createElement("canvas");
      cv.width = bmp.width; cv.height = bmp.height;
      cv.getContext("2d").drawImage(bmp, 0, 0);
      try { bmp.close(); } catch (e) {}
      sh.canvas = cv;
      var keep = sc.cur;
      sc.cur = sh;
      return straighten().then(function () { sc.cur = keep; });
    });
  }
  function deleteShot() {
    if (sc.edit === null) return;
    sc.pages.splice(sc.edit, 1);
    sc.cur = null; sc.edit = null;
    renderStrip();
    scView("cam");
    focusHome();
  }
  function retake() {
    // back to the camera; the next picture replaces this page
    sc.retake = sc.edit;
    sc.cur = null; sc.edit = null;
    if (!sc.stream) { scView("cam"); return; }
    scView("cam");
    focusHome();
  }

  // --- corners by hand ---
  var adj = null;   // { k, w, h, drag: { i, pid } }
  function openAdjust() {
    scView("adjust");
    var sh = sc.cur, cv = sh.canvas, st = $("sc-adjstage");
    var k = Math.min((st.clientWidth - 40) / cv.width, (st.clientHeight - 40) / cv.height);
    var w = Math.max(40, Math.floor(cv.width * k)), h = Math.max(40, Math.floor(cv.height * k));
    var box = $("sc-adjbox");
    box.style.width = w + "px"; box.style.height = h + "px";
    var ph = $("sc-photo"), dpr = Math.min(2, window.devicePixelRatio || 1);
    ph.width = Math.round(w * dpr); ph.height = Math.round(h * dpr);
    ph.getContext("2d").drawImage(cv, 0, 0, ph.width, ph.height);
    $("sc-quad").setAttribute("viewBox", "0 0 " + w + " " + h);
    adj = { w: w, h: h, drag: null };
    $("sc-retake").hidden = !!sh.photo || !sc.stream;
    placeHandles();
    setTimeout(function () { $("sc-next").focus(); }, 0);
  }
  function placeHandles() {
    var q = sc.cur.quad;
    [].forEach.call(document.querySelectorAll(".sc-h"), function (b) {
      var i = +b.getAttribute("data-i");
      b.style.left = (q[i][0] * 100) + "%";
      b.style.top = (q[i][1] * 100) + "%";
    });
    $("sc-poly").setAttribute("points", q.map(function (p) { return (p[0] * adj.w) + "," + (p[1] * adj.h); }).join(" "));
    $("sc-next").disabled = !SC.isConvex(q);
  }
  function moveCorner(i, fx, fy) {
    var q = sc.cur.quad.map(function (p) { return p.slice(); });
    q[i] = [Math.max(0, Math.min(1, fx)), Math.max(0, Math.min(1, fy))];
    sc.cur.quad = q;
    placeHandles();
  }
  // A magnified view of the picture around the corner being dragged,
  // above the finger (below it near the top), so the corner can be
  // placed exactly on a small screen.
  function drawLoupe(i) {
    var L = $("sc-loupe"), cv = sc.cur.canvas, p = sc.cur.quad[i];
    var x = L.getContext("2d"), R = 40;      // source pixels of the picture around the corner, at 3× on 240
    var sx = p[0] * cv.width, sy = p[1] * cv.height, scale = cv.width / adj.w;
    var half = R * scale;
    x.fillStyle = "#000";
    x.fillRect(0, 0, 240, 240);
    x.drawImage(cv, sx - half, sy - half, half * 2, half * 2, 0, 0, 240, 240);
    x.strokeStyle = "#d4af37"; x.lineWidth = 2;
    x.beginPath(); x.moveTo(120, 96); x.lineTo(120, 144); x.moveTo(96, 120); x.lineTo(144, 120); x.stroke();
    L.hidden = false;
    var px = p[0] * adj.w, py = p[1] * adj.h, size = 120;
    L.style.width = size + "px"; L.style.height = size + "px";
    L.style.left = Math.max(-20, Math.min(adj.w - size + 20, px - size / 2)) + "px";
    L.style.top = (py - size - 40 < -20 ? py + 40 : py - size - 40) + "px";
  }
  function onHandleDown(e) {
    var b = e.target.closest && e.target.closest(".sc-h");
    if (!b || !adj) return;
    e.preventDefault();
    b.focus({ preventScroll: true });
    adj.drag = { i: +b.getAttribute("data-i"), pid: e.pointerId };
    try { b.setPointerCapture(e.pointerId); } catch (x) {}
    drawLoupe(adj.drag.i);
  }
  function onHandleMove(e) {
    if (!adj || !adj.drag || e.pointerId !== adj.drag.pid) return;
    e.preventDefault();
    var r = $("sc-adjbox").getBoundingClientRect();
    moveCorner(adj.drag.i, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    drawLoupe(adj.drag.i);
  }
  function onHandleUp(e) {
    if (adj && adj.drag && e.pointerId === adj.drag.pid) { adj.drag = null; $("sc-loupe").hidden = true; }
  }
  function adjustDone() {
    if (!SC.isConvex(sc.cur.quad)) return;
    sc.cur.quad = SC.orderQuad(sc.cur.quad);
    straighten().then(openReview);
  }

  // Keyboard in the scanner: Esc goes back a step (or leaves); in the
  // corners, arrows move the focused corner (Shift: further).
  function scKey(e) {
    if (!$("modal-veil").hidden) return false;
    if (e.key === "Tab") { trapIn($("scanner"), e); return true; }
    if (e.key === "Escape") {
      e.preventDefault();
      if (sc.view === "cam") leaveScanner();
      else if (sc.view === "adjust" && sc.cur && sc.cur.warped) openReview();
      else { sc.cur = null; sc.edit = null; scView("cam"); focusHome(); }
      return true;
    }
    var h = e.target.closest && e.target.closest(".sc-h");
    if (h && /^Arrow/.test(e.key)) {
      e.preventDefault();
      var i = +h.getAttribute("data-i"), p = sc.cur.quad[i], st = e.shiftKey ? 0.02 : 0.004;
      moveCorner(i, p[0] + (e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0),
                    p[1] + (e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0));
    }
    return true;
  }

  function wireScanner() {
    [$("scan-btn"), $("scan-start"), $("scan-more")].forEach(function (b) { b.addEventListener("click", function () { openScanner(false); }); });
    [$("dev-start"), $("dev-more")].forEach(function (b) { b.addEventListener("click", function () { openScanner(true); }); });
    wireDevice();
    $("sc-close").addEventListener("click", leaveScanner);
    $("sc-done").addEventListener("click", function () { closeScanner(true); });
    $("sc-shoot").addEventListener("click", capture);
    $("sc-photos").addEventListener("click", pickPhotos);
    $("sc-msg-photos").addEventListener("click", pickPhotos);
    $("sc-torch").addEventListener("click", function () { setTorch(!(sc && sc.torch)); });
    $("sc-auto").addEventListener("change", function () {
      try { localStorage.setItem("oros-scanpdf-auto", $("sc-auto").checked ? "1" : "0"); } catch (e) {}
      if (sc) sc.hist = [];
    });
    $("sc-whole").addEventListener("click", function () { sc.cur.quad = SC.fullQuad(1, 1, 0); placeHandles(); });
    $("sc-retake").addEventListener("click", retake);
    $("sc-next").addEventListener("click", adjustDone);
    $("sc-corners").addEventListener("click", openAdjust);
    $("sc-rotl").addEventListener("click", function () { sc.cur.rot--; drawReview(); });
    $("sc-rotr").addEventListener("click", function () { sc.cur.rot++; drawReview(); });
    $("sc-del").addEventListener("click", deleteShot);
    $("sc-keep").addEventListener("click", keepShot);
    var box = $("sc-adjbox");
    box.addEventListener("pointerdown", onHandleDown);
    box.addEventListener("pointermove", onHandleMove);
    box.addEventListener("pointerup", onHandleUp);
    box.addEventListener("pointercancel", onHandleUp);
    $("sc-filters").addEventListener("keydown", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      var i = SC.FILTERS.indexOf(sc.cur.filter) + (e.key === "ArrowRight" ? 1 : -1);
      i = (i + SC.FILTERS.length) % SC.FILTERS.length;
      $("sc-filters").children[i].click();
    });
    window.addEventListener("resize", function () {
      if (!sc) return;
      if (sc.view === "review" && sc.cur && sc.cur.warped) drawReview();
      else if (sc.view === "adjust" && sc.cur) openAdjust();
    });
    // the camera stops when the app is hidden or closed
    document.addEventListener("visibilitychange", function () {
      if (!sc) return;
      if (sc.device) return;
      if (document.hidden) stopCamera();
      else if (!sc.stream) startCamera();
    });
    window.addEventListener("pagehide", function () { if (sc) stopCamera(); });
  }

  // ---------- 7d2. A scanner on this computer (orOS Bridge) ----------
  // device.js talks to orOS Bridge (0.9.0+) on 127.0.0.1; WIA or SANE
  // reaches the scanner. "Add from scanner" shows only when a bridge
  // with scanners answers. Pages come in strips (ORS1), are put
  // together here and kept like camera pages (full corners, a look from
  // the colour mode), so tapping one gives corners, looks and turns.
  // Pairing is shared with Studio (same browser, same key).
  var DV = window.ScanPdfDevice;
  var dvc = null;           // the bridge client, made once
  var dv = null;            // this scanner screen: { list, scanning, builder, chain, unsub }
  var DV_PREFS = "oros-scanpdf-device";
  function devPrefs() {
    var p = {};
    try { p = JSON.parse(localStorage.getItem(DV_PREFS) || "{}") || {}; } catch (e) {}
    return { scanner: typeof p.scanner === "string" ? p.scanner : "", source: p.source, mode: p.mode,
             dpi: typeof p.dpi === "number" ? p.dpi : 0, read: p.read === true };
  }
  function saveDevPrefs(p) { try { localStorage.setItem(DV_PREFS, JSON.stringify(p)); } catch (e) {} }
  function devClient() {
    if (!dvc && DV && typeof WebSocket === "function") dvc = DV.client(WebSocket, localStorage);
    return dvc;
  }
  // Is a bridge with scanners here? Then the buttons show.
  var dvProbing = false, dvSeen = false;
  function devProbe() {
    var c = devClient();
    if (!c || dvProbing || dvSeen) return;
    dvProbing = true;
    c.connect(2000).then(function (r) {
      dvProbing = false;
      if (r === "ok" || r === "pair") { dvSeen = true; $("dev-start").hidden = false; $("dev-more").hidden = false; }
    }, function () { dvProbing = false; });
  }
  function isWhole(q) {
    var w = SC.fullQuad(1, 1, 0);
    return q && q.length === 4 && q.every(function (p, i) { return Math.abs(p[0] - w[i][0]) < 1e-9 && Math.abs(p[1] - w[i][1]) < 1e-9; });
  }
  function devMsg(key, params, bad) {
    var m = $("dv-msg");
    m.textContent = key ? t(key, params) : "";
    m.classList.toggle("bad", !!bad);
  }
  function devFocus() {
    if (!$("dv-pair").hidden) return $("dv-code");
    if (!$("dv-scan").disabled) return $("dv-scan");
    return $("dv-again");
  }
  function devState(view) {
    // view: "wait" | "pair" | "form" | "none"
    $("dv-pair").hidden = view !== "pair";
    $("dv-form").hidden = view !== "form";
    $("dv-scan").disabled = view !== "form" || !dv || !dv.list.length || dv.scanning;
    $("dv-again").hidden = view === "pair";
    $("dv-again").disabled = !!(dv && dv.scanning);
    $("dv-cancel").hidden = !(dv && dv.scanning);
    ["dv-scanner", "dv-source", "dv-mode", "dv-dpi", "dv-read"].forEach(function (id) { $(id).disabled = !!(dv && dv.scanning); });
  }
  function devOpen() {
    dv = { list: [], scanning: false, builder: null, chain: Promise.resolve(), unsub: null };
    var c = devClient();
    devState("wait");
    if (!c) { devMsg("dv.nobridge", null, true); return; }
    devMsg("dv.connecting");
    dv.unsub = c.on(devEvent);
    c.connect(4000).then(function (r) {
      if (!dv) return;
      if (r === "old") { devMsg("dv.old", null, true); devState("none"); return; }
      if (r === "pair") { devMsg(""); devState("pair"); setTimeout(function () { $("dv-show").focus(); }, 0); return; }
      devLook(false);
    }, function () {
      if (!dv) return;
      devMsg("dv.nobridge", null, true);
      devState("none");
    });
  }
  function devClose() {
    if (!dv) return;
    if (dv.scanning && dvc) dvc.cancel();
    if (dv.unsub) dv.unsub();
    dv = null;
  }
  function devLook(full) {
    var c = devClient();
    if (!dv || !c) return;
    devMsg("dv.looking");
    devState("wait");
    var p = (c.connected() ? Promise.resolve("ok") : c.connect(4000)).then(function (r) {
      if (r !== "ok") throw new Error(r);
      return c.scanners(full);
    });
    p.then(function (res) {
      if (!dv) return;
      dv.list = res.list;
      if (!res.list.length) { devMsg(res.nosane ? "dv.nosane" : "dv.none", null, true); devState("none"); return; }
      devMsg("");
      devFill();
      devState("form");
      setTimeout(function () { if (sc && sc.view === "cam") $("dv-scan").focus(); }, 0);
    }, function (e) {
      if (!dv) return;
      if (e && e.message === "pair") { devMsg(""); devState("pair"); return; }
      devMsg("dv.nobridge", null, true);
      devState("none");
    });
  }
  function fillSelect(s, opts, value) {
    s.textContent = "";
    opts.forEach(function (o) {
      var op = document.createElement("option");
      op.value = String(o[0]); op.textContent = o[1]; op.selected = String(o[0]) === String(value);
      s.appendChild(op);
    });
  }
  function devCurrent() {
    var id = $("dv-scanner").value;
    return dv.list.filter(function (x) { return x.id === id; })[0] || dv.list[0];
  }
  function devFill(keepScanner) {
    var p = devPrefs();
    var sid = keepScanner ? $("dv-scanner").value : p.scanner;
    if (!dv.list.some(function (x) { return x.id === sid; })) sid = dv.list[0].id;
    fillSelect($("dv-scanner"), dv.list.map(function (x) { return [x.id, x.name]; }), sid);
    var cur = devCurrent(), ch = DV.choose(cur, p);
    fillSelect($("dv-source"), cur.sources.map(function (k) { return [k, t("dv.src." + k)]; }), ch.source);
    fillSelect($("dv-mode"), cur.modes.map(function (k) { return [k, t("dv.m." + k)]; }), ch.mode);
    fillSelect($("dv-dpi"), cur.dpi.map(function (d) { return [d, t("dv.dpiN", { n: d })]; }), ch.dpi);
    $("dv-read").checked = p.read;
  }
  function devSettings() {
    return { scanner: $("dv-scanner").value, source: $("dv-source").value, mode: $("dv-mode").value,
             dpi: parseInt($("dv-dpi").value, 10) || 300, read: $("dv-read").checked };
  }
  function devScan() {
    var c = devClient();
    if (!dv || !c || dv.scanning || !dv.list.length) return;
    var o = devSettings();
    saveDevPrefs(o);
    dv.scanning = true;
    dv.mode = o.mode;
    dv.got = 0;
    dv.builder = null;
    devState("form");
    devMsg("dv.page", { n: 1, p: 0 });
    c.start(o).then(function () { $("dv-cancel").focus(); }, function (e) {
      if (!dv) return;
      dv.scanning = false;
      devState("form");
      devMsg(DV.errKey(e && e.message), null, true);
    });
  }
  function devEvent(m) {
    if (!dv) return;
    if (m.event === "closed") {
      if (dv.scanning) { dv.scanning = false; devMsg("dv.nobridge", null, true); devState("none"); }
      return;
    }
    if (!dv.scanning) return;
    if (m.event === "strip") {
      if (!dv.builder) dv.builder = DV.pageBuilder();
      dv.builder.add(m.strip);
      return;
    }
    if (m.event === "scanProgress") {
      devMsg("dv.page", { n: (m.page | 0) + 1, p: Math.max(0, Math.min(100, m.pct | 0)) });
      return;
    }
    if (m.event === "scanPage") {
      var b = dv.builder, img = b && b.done({ width: m.width, height: m.height, channels: m.channels });
      dv.builder = null;
      if (img) { dv.got++; devKeep(img, dv.mode); }
      return;
    }
    if (m.event === "scanDone" || m.event === "scanError") {
      dv.scanning = false;
      dv.builder = null;
      devState("form");
      if (m.event === "scanError") devMsg(DV.errKey(m.code), null, true);
      else if (m.cancelled) devMsg("dv.stopped");
      else devMsg(dv.got === 1 ? "dv.got.one" : "dv.got", { n: dv.got });
      setTimeout(function () { if (sc && sc.view === "cam" && sc.device) devFocus().focus(); }, 0);
    }
  }
  // A scanned page joins the strip as it comes, one after the other.
  function devKeep(img, mode) {
    var s0 = sc;
    dv.chain = dv.chain.then(function () {
      if (!sc || sc !== s0) return;
      var cv = document.createElement("canvas");
      cv.width = img.width; cv.height = img.height;
      var x = cv.getContext("2d"), id = x.createImageData(img.width, img.height);
      id.data.set(img.data);
      x.putImageData(id, 0, 0);
      var sh = { canvas: cv, quad: SC.fullQuad(1, 1, 0), filter: DV.lookFor(mode), rot: 0, photo: true, device: true, warped: id };
      var out = shotCanvas(sh);
      return new Promise(function (res) {
        out.toBlob(function (blob) {
          if (!blob || !sc || sc !== s0) { res(); return; }
          var pg = { blob: blob, shot: sh, thumb: thumbCanvas(out) };
          cv.toBlob(function (raw) { sh.raw = raw; dropBig(sh); res(); }, "image/jpeg", 0.92);
          sc.pages.push(pg);
          renderStrip();
          say(t("sc.kept", { n: sc.pages.length }));
        }, "image/jpeg", 0.85);
      });
    });
  }
  function wireDevice() {
    $("dv-again").addEventListener("click", function () { devLook(true); });
    $("dv-scan").addEventListener("click", devScan);
    $("dv-cancel").addEventListener("click", function () { if (dvc) dvc.cancel(); });
    $("dv-scanner").addEventListener("change", function () { if (dv) devFill(true); });
    $("dv-read").addEventListener("change", function () { var p = devSettings(); saveDevPrefs(p); });
    $("dv-show").addEventListener("click", function () {
      var c = devClient();
      if (!c) return;
      c.pair().then(function () { devMsg(""); $("dv-code").focus(); }, function () { devMsg("dv.nobridge", null, true); });
    });
    function sendCode() {
      var c = devClient(), code = $("dv-code").value;
      if (!c || code.replace(/\D/g, "").length !== 6) { devMsg("dv.badCode", null, true); return; }
      c.sendCode(code).then(function () { $("dv-code").value = ""; devLook(false); }, function () { devMsg("dv.badCode", null, true); });
    }
    $("dv-pairgo").addEventListener("click", sendCode);
    $("dv-code").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); sendCode(); } });
    devProbe();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) devProbe(); });
  }

  // ---------- 7e. Reading text (OCR) ----------
  // Text recognition = Tesseract.js (Apache-2.0), vendored under
  // vendor/tesseract/ with the Greek and English data (about 7 MB),
  // loaded only when text is read; it runs in its own worker, so the
  // page stays responsive, and nothing leaves this device. What it
  // found is kept per page (src:idx) for this session: Save puts it
  // under the page as invisible text (pdfops, ocr.js), Text shows it.
  var OCR_BASE = "../vendor/tesseract/";
  var OCR_IDLE = 120000;                     // the worker is let go after 2 minutes unused
  var ocrBy = {};                            // "src:idx" -> ocr.record | { own: true, text }
  var ocrLoad = null, ocrW = null, ocrWLang = "", ocrIdleT = null, ocrJob = null;
  function ocrScript() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (ocrLoad) return ocrLoad;
    ocrLoad = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = OCR_BASE + "tesseract.min.js";
      s.onload = function () { window.Tesseract ? res(window.Tesseract) : rej(codeErr("ocr")); };
      s.onerror = function () { s.remove(); ocrLoad = null; rej(codeErr("ocr")); };
      document.head.appendChild(s);
    });
    return ocrLoad;
  }
  function dropWorker() {
    clearTimeout(ocrIdleT); ocrIdleT = null;
    var w = ocrW;
    ocrW = null; ocrWLang = "";
    if (w) { try { w.terminate(); } catch (e) {} }
  }
  function ocrWorker(lang, job) {
    clearTimeout(ocrIdleT); ocrIdleT = null;
    if (ocrW && ocrWLang === lang) return Promise.resolve(ocrW);
    dropWorker();
    var base = new URL(OCR_BASE, location.href).href;
    var codes = lang.split("+"), own = codes.every(function (c) { return c === "ell" || c === "eng"; });
    return ocrScript().then(function (T) {
      return T.createWorker(codes, 1, {
        workerPath: base + "worker.min.js",
        corePath: base + "tesseract-core-lstm.js",
        langPath: own ? base.replace(/\/$/, "") : "https://koulaxizis.github.io/oros-models/ocr",
        workerBlobURL: false,
        cachePath: "oros-scanpdf-ocr",
        logger: function (m) {
          if (!m || typeof m.progress !== "number" || job.stop) return;
          job.pct = Math.round(m.progress * 100);
          job.paint();
        }
      });
    }).then(function (w) {
      if (job.stop) { try { w.terminate(); } catch (e) {} throw codeErr("stop"); }
      ocrW = w; ocrWLang = lang;
      return w;
    }, function (e) { throw e && e.code ? e : codeErr("ocr"); });
  }
  function hasText(p) {
    var r = ocrBy[baseKey(p)];
    return !!(r && (r.own || (r.words && r.words.length)));
  }
  // Words to draw: a page with its own text needs none, except when
  // Compress turns it into a picture (pictures: true).
  function ocrRecords(pictures) {
    var out = {};
    Object.keys(ocrBy).forEach(function (k) {
      var r = ocrBy[k];
      if (r.words && r.words.length && (pictures || !r.own)) out[k] = r;
    });
    return out;
  }
  // Pages of the list still to read in that language (each page once,
  // however many copies the list has). With pictures, pages with their
  // own text are read too, as Compress keeps only what was read.
  function toRead(list, lang, pictures) {
    var seen = {}, out = [];
    list.forEach(function (p) {
      var k = baseKey(p), r = ocrBy[k];
      if (seen[k] || (r && (r.own ? !pictures || r.words : r.lang === lang))) return;
      seen[k] = true;
      out.push(p);
    });
    return out;
  }
  // A picture of the page as it shows (turned), for reading: about
  // 2500 pixels on the long side, white behind it.
  var OCR_SIDE = 2480;
  function ocrCanvas(p) {
    var src = sources[p.src], g = geomOf(p);
    if (!g) return Promise.reject(codeErr("ocr"));
    if (src.kind === "image") {
      return createImageBitmap(new Blob([src.img.bytes])).then(function (bmp) {
        var k = Math.min(2, OCR_SIDE / Math.max(bmp.width, bmp.height));
        var w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
        var turned = g.R % 180 !== 0, cv = document.createElement("canvas");
        cv.width = turned ? h : w; cv.height = turned ? w : h;
        var ctx = cv.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.translate(cv.width / 2, cv.height / 2);
        ctx.rotate(g.R * Math.PI / 180);
        ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
        try { bmp.close(); } catch (e) {}
        return { cv: cv, g: g, W: src.img.w, H: src.img.h };
      });
    }
    return pjsDoc(src).then(function (doc) { return doc.getPage(p.idx + 1); }).then(function (pg) {
      var v1 = pg.getViewport({ scale: 1, rotation: g.R });
      var vp = pg.getViewport({ scale: OCR_SIDE / Math.max(v1.width, v1.height), rotation: g.R });
      var cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.floor(vp.width)); cv.height = Math.max(1, Math.floor(vp.height));
      var ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
      return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
        try { pg.cleanup(); } catch (e) {}
        return { cv: cv, g: g, W: g.W, H: g.H };
      });
    });
  }
  // The PDF's own text of a page, when it has some (then it is not read).
  var OWN_MIN = 20;
  function ownText(p) {
    var src = sources[p.src];
    if (src.kind !== "pdf") return Promise.resolve("");
    return pjsDoc(src).then(function (doc) { return doc.getPage(p.idx + 1); }).then(function (pg) {
      return pg.getTextContent().then(function (tc) {
        var s = "";
        (tc.items || []).forEach(function (it) {
          if (typeof it.str !== "string") return;
          s += it.str + (it.hasEOL ? "\n" : it.str ? " " : "");
        });
        s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
        return s.replace(/\s/g, "").length >= OWN_MIN ? s : "";
      });
    }).then(null, function () { return ""; });
  }
  // Read the pages of `list` that need it. Resolves { read, found,
  // stopped } once done or stopped; pages read before Stop are kept.
  function readPages(list, lang, pictures) {
    var todo = toRead(list, lang, pictures), n = todo.length;
    var job = { stop: false, i: 0, pct: 0, loading: true, found: 0 };
    // Stop ends the wait at once, even while the worker is busy
    job.stopped = new Promise(function (res) { job.onStop = res; }).then(function () { throw codeErr("stop"); });
    job.stopped.then(null, function () {});
    function orStop(pr) { return Promise.race([pr, job.stopped]); }
    if (!n) return Promise.resolve({ read: 0, found: 0, stopped: false });
    ocrJob = job;
    job.paint = function () {
      showBusy(job.loading ? t("ocr.load", { p: job.pct }) : t("ocr.page", { i: job.i, n: n, p: job.pct }));
    };
    $("busy-stop").hidden = false;
    job.paint();
    var chain = Promise.resolve(), worker = null;
    todo.forEach(function (p, i) {
      chain = chain.then(function () {
        if (job.stop) return;
        job.i = i + 1; job.pct = 0;
        job.paint();
        var had = ocrBy[baseKey(p)];
        return orStop(had && had.own ? Promise.resolve(had.text) : ownText(p)).then(function (own) {
          if (own && !pictures) { ocrBy[baseKey(p)] = { own: true, text: own }; job.found++; return; }
          return orStop(worker ? Promise.resolve(worker) : ocrWorker(lang, job)).then(function (w) {
            worker = w;
            job.loading = false; job.pct = 0;
            job.paint();
            return ocrCanvas(p).then(function (pic) {
              if (job.stop) throw codeErr("stop");
              return orStop(w.recognize(pic.cv, {}, { text: true, blocks: true })).then(function (res) {
                var found = O.wordsFrom(res && res.data, pic.cv.width, pic.cv.height);
                pic.cv.width = pic.cv.height = 0;
                if (job.stop) return;
                var rec = O.record(found, pic.g.R, pic.W, pic.H, lang);
                // a page with its own text keeps showing that text; the words only go under its picture
                if (own) { rec.own = true; rec.text = own; }
                ocrBy[baseKey(p)] = rec;
                if (own || found.words.length) job.found++;
              });
            });
          });
        });
      });
    });
    function end(stopped) {
      if (ocrJob === job) ocrJob = null;
      $("busy-stop").hidden = true;
      hideBusy();
      if (ocrW) { clearTimeout(ocrIdleT); ocrIdleT = setTimeout(dropWorker, OCR_IDLE); }
      renderAll();
      return { read: job.stop ? Math.max(0, job.i - 1) : n, found: job.found, stopped: stopped };
    }
    return chain.then(function () { return end(job.stop); }, function (e) {
      if (job.stop || (e && e.code === "stop")) return end(true);
      end(false);
      throw e && e.code ? e : codeErr("ocr");
    });
  }
  function stopReading() {
    if (!ocrJob) return;
    ocrJob.stop = true;
    ocrJob.onStop();
    dropWorker();                            // ends the page being read now
  }

  // LANG-DL (Λ2): the languages whose text recognition was downloaded in
  // Settings › Language & search › Languages for your texts, read with
  // English and Greek from orOS's own copy (oros-models ocr/).
  var extraOcr = [];
  function langChoice(value) {
    var opts = [["ell+eng", t("ocr.both")], ["ell", t("ocr.ell")], ["eng", t("ocr.eng")]];
    extraOcr.forEach(function (x) { opts.push([x.tess + "+eng+ell", t("ocr.extra").replace("{name}", x.name)]); });
    if (value && !opts.some(function (o) { return o[0] === value; })) value = "ell+eng";
    return select(opts, value);
  }
  (function loadExtraOcr() {
    try { if (!/"ocr"/.test(localStorage.getItem("oros-langs") || "")) return; } catch (e) { return; }
    var sc = document.createElement("script");
    sc.src = "../langs.js";
    sc.onload = function () {
      var L = window.OrosLangs;
      if (L) L.ready("ocr").then(function (list) {
        var ui = /^el/.test(document.documentElement.lang || "") ? "el" : "en";
        extraOcr = list.filter(function (l) { return l.parts.ocr.tess; }).map(function (l) { return { tess: l.parts.ocr.tess, name: L.label(l, ui) }; });
      }, function () {});
    };
    document.head.appendChild(sc);
  })();
  function readDialog() {
    var k = selKeys(), body = el("div", "form");
    body.appendChild(el("p", "hint small", t("ocr.hint")));
    var lang = langChoice(prefs.ocr);
    body.appendChild(field(t("ocr.lang"), lang));
    if (k.length && k.length < pages.length) {
      var box = el("fieldset", "seg");
      box.appendChild(el("legend", "field-l", t("ocr.scope")));
      box.appendChild(radio("scope", "all", tn("ocr.all", pages.length), false));
      box.appendChild(radio("scope", "sel", tn("ocr.sel", k.length), true));
      body.appendChild(box);
    }
    body.appendChild(el("p", "hint small", t("ocr.dl")));
    openModal(t("ocr.title"), body, t("ocr.go"), function () {
      var list = radioVal(body, "scope") === "sel" ? pages.filter(function (p) { return sel[p.key]; }) : pages.slice();
      prefs.ocr = C.readPrefs({ ocr: lang.value }).ocr; savePrefs();
      closeModal();
      readPages(list, prefs.ocr).then(function (r) {
        if (r.stopped) showToast(tn("ocr.stopped", r.read));
        textDialog(list);
      }, function () { showToast(t("ocr.err")); });
    });
  }
  // The text of the pages, page by page: copy it or send it to an app.
  function pagesText(list) {
    return list.map(function (p) {
      var r = ocrBy[baseKey(p)];
      return r && r.text ? r.text : "";
    });
  }
  function textDialog(list) {
    var texts = pagesText(list), any = texts.some(function (s) { return s.trim(); });
    var body = el("div", "form");
    if (!any) {
      body.appendChild(el("p", "", t("ocr.none")));
      openModal(t("txt.title"), body, t("btn.done"), closeModal);
      return;
    }
    var view = el("div", "ocr-text");
    view.tabIndex = 0;
    view.setAttribute("role", "document");
    view.setAttribute("aria-label", t("txt.title"));
    texts.forEach(function (s, i) {
      view.appendChild(el("h3", "", t("txt.page", { n: indexOf(list[i].key) + 1 })));
      view.appendChild(el("p", s.trim() ? "" : "hint small", s.trim() || t("txt.empty")));
    });
    body.appendChild(view);
    var all = texts.map(function (s, i) { return s.trim() ? s.trim() : ""; }).filter(Boolean).join("\n\n");
    var row = el("div", "txt-btns");
    var send = sendApi();
    if (send) {
      var sb = el("button", "btn", t("txt.send"));
      sb.type = "button";
      sb.addEventListener("click", function () {
        closeModal();
        send.open({ kind: "text", data: { title: defaultBase(), text: all } });
      });
      row.appendChild(sb);
    }
    if (row.firstChild) body.appendChild(row);
    openModal(t("txt.title"), body, t("txt.copy"), function () {
      copyText(all).then(function () { showToast(t("txt.copied")); }, function () { showToast(t("txt.noCopy")); });
    });
    $("modal-cancel").textContent = t("btn.closeIt");
  }
  function copyText(s) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") return navigator.clipboard.writeText(s);
    return new Promise(function (res, rej) {
      var ta = document.createElement("textarea");
      ta.value = s; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) {}
      ta.remove();
      ok ? res() : rej(new Error("copy"));
    });
  }
  function sendApi() {
    try { return window.parent !== window && window.parent.orosSend && typeof window.parent.orosSend.open === "function" ? window.parent.orosSend : null; }
    catch (e) { return null; }
  }
  // Save › Make it searchable: on by default when the list has scans
  // or pages already read.
  function wantsRead(list) {
    if (prefs.read !== "auto") return prefs.read === "on";
    return list.some(function (p) { return sources[p.src].scan || hasText(p); });
  }

  // Universal search: PDFs saved into Files, by name and text (search.js).
  // Files › Documents inbox (device-local, R10): paths files/docs.js
  // adds as documents the next time Files runs (DOCS-1 wave 2).
  var DOCS_INBOX = "oros-files-docs-inbox";
  function toDocsInbox(path) {
    try {
      var cur = JSON.parse(localStorage.getItem(DOCS_INBOX) || "[]");
      if (!Array.isArray(cur)) cur = [];
      cur = cur.filter(function (x) { return x && x.p !== path; }).slice(-199);
      cur.push({ p: path, at: Date.now(), from: "scanpdf" });
      localStorage.setItem(DOCS_INBOX, JSON.stringify(cur));
      return true;
    } catch (e) { return false; }
  }
  function indexDoc(path, name, list) {
    var text = pagesText(list).filter(function (s) { return s.trim(); }).join(" ");
    var cur = null;
    try { cur = JSON.parse(localStorage.getItem(O.INDEX_KEY) || "null"); } catch (e) {}
    var next = O.addToIndex(cur, { p: path, n: C.baseName(name), t: text, k: list.length }, Date.now());
    try { localStorage.setItem(O.INDEX_KEY, JSON.stringify(next)); } catch (e) {}
  }
  function indexCount() {
    try { return O.cleanIndex(JSON.parse(localStorage.getItem(O.INDEX_KEY) || "null")).length; } catch (e) { return 0; }
  }

  // ---------- 7f. Signature requests (sign-core.js, sign.html) ----------
  // Ask to sign: the pages go out as one PDF with the fields beside it
  // (an encrypted link with an expiry, share/relay.js); the original
  // is kept in Files › PDF › Signatures. The answer comes back as a
  // link (…/scanpdf/#signed=…); the signed PDF is made here from that
  // original, so nothing of the pages comes from the other side.
  // The list of requests is sync slice "scanpdfSign".
  var SG = window.ScanPdfSign, RL = window.OrosShareRelay;
  var DAY_MS = 86400000, SIGN_DIR = "Signatures", ANSWERS_DIR = "Answers", SIGN_ME = "oros-scanpdf-signme", MAX_SEND = 24 * 1048576;
  var signStore = null, signQuiet = false, listOpen = false;
  function signDir() { return C.diskDir() + "/" + SIGN_DIR; }
  function syncApi() { try { return (window.parent && window.parent.orosSync) || null; } catch (e) { return null; } }
  function loadSign() {
    if (!signStore) {
      try { signStore = SG.readStore(JSON.parse(localStorage.getItem(SG.STORE_KEY) || "null")); }
      catch (e) { signStore = SG.readStore(null); }
    }
    return signStore;
  }
  function saveSign(next) {
    signStore = SG.canonStore(next);
    try { localStorage.setItem(SG.STORE_KEY, JSON.stringify(signStore)); } catch (e) {}
    if (signQuiet) return;
    var api = syncApi();
    if (api && typeof api.markDirty === "function") api.markDirty();
  }
  function registerSignSlice() {
    var api = syncApi();
    if (!SG || !api || typeof api.registerSlice !== "function") return;
    api.registerSlice(SG.SLICE, function () { return SG.canonStore(loadSign()); }, function (incoming) {
      signQuiet = true;                       // R6: a pull never marks dirty
      try { saveSign(SG.readStore(incoming)); } finally { signQuiet = false; }
      if (listOpen) renderList();
    }, SG.STORE_KEY, SG.merge);
  }
  function me() {
    try { var m = JSON.parse(localStorage.getItem(SIGN_ME) || "null"); return m && typeof m === "object" ? m : {}; } catch (e) { return {}; }
  }
  function fmtDay(ms) {
    try { return new Date(ms).toLocaleDateString(LOC, { day: "numeric", month: "short", year: "numeric" }); }
    catch (e) { return new Date(ms).toISOString().slice(0, 10); }
  }
  function textArea(value, max, rows) {
    var ta = document.createElement("textarea");
    ta.maxLength = max; ta.rows = rows || 3; ta.value = value || "";
    return ta;
  }
  function inputOf(type, value, max) {
    var i = document.createElement("input");
    i.type = type; i.maxLength = max; i.value = value || ""; i.spellcheck = false;
    return i;
  }
  // A signature field (for signer `who`, when given) on some page.
  function hasSigField(who) {
    return pages.some(function (p) {
      return (p.ov || []).some(function (o) { return o.t === "field" && o.k === "sig" && (!who || (o.s || 1) === who); });
    });
  }
  function fieldCount() {
    return pages.reduce(function (n, p) { return n + (p.ov || []).filter(function (o) { return o.t === "field"; }).length; }, 0);
  }

  function requestDialog() {
    if (!pages.length) { listDialog(); return; }
    if (!SG || !RL || !window.crypto || !window.crypto.subtle || !window.PDFLib) { showToast(t("rq.noCrypto")); return; }
    var m = me(), body = el("div", "form");
    var n = docSigners(), auto = n === 1 && !hasSigField();
    body.appendChild(el("p", "hint small", auto ? t("rq.autoField") : n > 1 ? t("rq.signers", { n: n }) : tn("rq.fields", fieldCount())));
    var doc = inputOf("text", defaultBase(), 120), who = [];
    var by = inputOf("text", m.by || "", 120), be = inputOf("email", m.be || "", 254), msg = textArea("", 1000, 3);
    by.autocomplete = "name"; be.autocomplete = "email";
    body.appendChild(field(t("rq.doc"), doc));
    // one name and email per signer (several signers: each in its own box)
    for (var i = 0; i < n; i++) {
      var to = inputOf("text", "", 120), te = inputOf("email", "", 254), box = body;
      to.autocomplete = "off"; te.autocomplete = "off";
      if (n > 1) {
        box = el("fieldset", "rq-signer rq-s" + (i + 1));
        box.appendChild(el("legend", "field-l", t("rq.signer", { n: i + 1 })));
        body.appendChild(box);
      }
      box.appendChild(field(t("rq.to"), to));
      box.appendChild(field(t("rq.te"), te));
      who.push({ to: to, te: te });
    }
    body.appendChild(field(t("rq.by"), by));
    body.appendChild(field(t("rq.be"), be));
    body.appendChild(field(t("rq.msg"), msg));
    var days = el("fieldset", "seg");
    days.appendChild(el("legend", "field-l", t("rq.days")));
    [1, 7, 30].forEach(function (d) { days.appendChild(radio("rqdays", String(d), t(d === 1 ? "rq.day1" : d === 7 ? "rq.day7" : "rq.day30"), d === 7)); });
    body.appendChild(days);
    var lock = check(t("rq.lock"), false), code = inputOf("text", "", 200);
    code.autocomplete = "off";
    var lockBox = el("div", "opt-fields");
    lockBox.appendChild(field(t("rq.code"), code));
    lockBox.appendChild(el("p", "hint small", t("rq.codeHint")));
    body.appendChild(lock.row);
    body.appendChild(lockBox);
    function syncLock() { lockBox.hidden = !lock.box.checked; }
    lock.box.addEventListener("change", syncLock);
    syncLock();
    var err = el("p", "hint small err");
    err.hidden = true;
    body.appendChild(err);
    body.appendChild(el("p", "hint small", t("rq.legal")));
    openModal(t("rq.title"), body, t("rq.send"), function () {
      function bad(key, inp) { err.textContent = t(key); err.hidden = false; if (inp) inp.focus(); }
      var o = { n: doc.value.trim() || defaultBase(), by: by.value.trim(),
                be: be.value.trim(), msg: msg.value, days: Number(radioVal(body, "rqdays")) || 7,
                code: lock.box.checked ? code.value : "",
                signers: who.map(function (w) { return { to: w.to.value.trim(), te: w.te.value.trim() }; }) };
      for (var j = 0; j < who.length; j++) {
        if (!o.signers[j].to) return bad("rq.needTo", who[j].to);
        if (o.signers[j].te && !SG.email(o.signers[j].te)) return bad("rq.badEmail", who[j].te);
        if (n > 1 && !hasSigField(j + 1)) { err.textContent = t("rq.needSig", { n: j + 1 }); err.hidden = false; return; }
      }
      if (!o.by) return bad("rq.needBy", by);
      if (o.be && !SG.email(o.be)) return bad("rq.badEmail", be);
      if (lock.box.checked && o.code.length < 6) return bad("rq.shortCode", code);
      try { localStorage.setItem(SIGN_ME, JSON.stringify({ by: o.by, be: o.be })); } catch (e) {}
      closeModal();
      sendRequest(o, auto);
    });
  }
  // No signature field yet: one at the bottom right of the last page.
  function autoField() {
    var p = pages[pages.length - 1], g = p && geomOf(p);
    if (!g) return;
    var at = C.ovAt(0.7, 0.86, g.W, g.H, g.R), map = {};
    map[p.key] = C.cloneOv(p.ov).concat([{ id: ovId(), t: "field", k: "sig", w: 0.32, h: 0.09, req: true, cx: at.cx, cy: at.cy, A: g.R }]);
    edit(C.setOverlays(pages, map));
  }
  function sendErr(e) {
    var c = e && (e.code || e.message);
    return ["full", "rate", "net", "big"].indexOf(c) >= 0 ? "rq.err." + c : c === "font" ? "err.font" : "rq.err.bad";
  }
  // A new random id (22 base64url characters), for a group of signers.
  function newId() {
    var b = new Uint8Array(16), out = "";
    crypto.getRandomValues(b);
    for (var i = 0; i < b.length; i++) out += String.fromCharCode(b[i]);
    return btoa(out).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  // One request per signer (several signers: each one gets the same
  // PDF, their own fields, link and reply box; the items share g).
  function sendRequest(o, auto) {
    if (auto) autoField();
    var list = pages.slice(), geoms = list.map(geomOf), bytes = null, reqs = [], path = "", made = [];
    var n = o.signers.length, gid = n > 1 ? newId() : "";
    if (geoms.some(function (g) { return !g; })) { showToast(t("rq.err.bad")); return; }
    showBusy(t("rq.making"));
    buildPdf(list, o.n).then(function (blob) { return blob.arrayBuffer(); }).then(function (ab) {
      bytes = new Uint8Array(ab);
      if (bytes.length > MAX_SEND) throw codeErr("big");
      return SG.sha256(bytes);
    }).then(function (h) {
      var fields = SG.fieldsOf(list.map(function (p, i) { return { ov: p.ov, g: geoms[i] }; }));
      var parts = n > 1 ? SG.splitFields(fields) : [fields];
      o.signers.forEach(function (w, i) {
        var og = n > 1 ? o.signers.filter(function (x, k) { return k !== i; }).map(function (x) { return x.to; }) : undefined;
        var req = SG.cleanRequest({ v: 1, n: o.n, h: h, pages: list.length, by: o.by, be: o.be, to: w.to, te: w.te, msg: o.msg,
                                    lang: LANG === "el" ? "el" : "en", lk: o.code ? 1 : 0,
                                    fields: parts[i] || [], og: og });
        reqs.push(req);
      });
      if (reqs.some(function (r) { return !r; })) throw codeErr("bad");
      showBusy(t("rq.saving"));
      return writeToFiles(new Blob([bytes], { type: "application/pdf" }), signDir(), SG.sentName(reqs[0].n))
        .then(function (p) { path = p; }, function () { path = ""; });
    }).then(function () {
      showBusy(t("rq.sending"));
      // a reply box per signer, so the answers come back on their own
      // (wave 4); without one (an older relay, no room) as a link
      var until = Date.now() + (o.days || 7) * DAY_MS + 30 * DAY_MS;
      return RL.boxes ? RL.boxes(n, { exp: until }).then(null, function () { return []; }) : [];
    }).then(function (bxs) {
      return reqs.reduce(function (c, req, i) {
        return c.then(function () {
          var box = bxs && bxs[i] || null;
          var d = box ? Object.assign({}, req, { bx: { id: box.id, k: box.key, w: box.wt } }) : req;
          return RL.create({ v: 1, k: "sign", d: d }, { days: o.days, password: o.code || undefined, bin: bytes }).then(function (r) {
            made.push({ r: r, box: box, req: req, i: i });
          });
        });
      }, Promise.resolve()).then(function () {
        // boxes made but not used (fewer requests went out) go again
        (bxs || []).slice(reqs.length).forEach(function (b) { if (RL.revoke) RL.revoke(b.id, b.rt).then(null, function () {}); });
        made.forEach(function (m) {
          var it = { id: m.r.id, a: Date.now(), q: m.req, x: m.r.exp, c: m.r.code, d: m.r.del };
          if (path) it.p = path;
          if (m.box) it.b = { id: m.box.id, k: m.box.key, r: m.box.rt };
          if (gid) it.g = { id: gid, i: m.i, n: n };
          saveSign(SG.addItem(loadSign(), it));
        });
        hideBusy();
        linkDialog(made.map(function (m) { return m.r.id; }));
        if (!path) showToast(t("rq.noKeep"));
      }, function (e) {
        // a request that could not go: none of them stays out
        made.forEach(function (m) { if (m.r.del) RL.revoke(m.r.id, m.r.del).then(null, function () {}); });
        (bxs || []).forEach(function (b) { if (RL.revoke) RL.revoke(b.id, b.rt).then(null, function () {}); });
        throw e;
      });
    }).catch(function (e) {
      hideBusy();
      try { console.error("[orOS] scanpdf sign request:", e); } catch (x) {}
      showToast(t(sendErr(e)));
    });
  }
  function origin() {
    // links go to people outside this computer: a local orOS (Portable,
    // a test server) hands out the public address instead
    try {
      var o = location.origin;
      if (/^https:\/\//.test(o) && !/^https:\/\/(localhost|127\.|\[::1\])/.test(o)) return o;
    } catch (e) {}
    return "https://useoros.online";
  }
  function mailShell() {
    var shell = null;
    try { shell = window.parent !== window && typeof window.parent.__orosOpenAt === "function" ? window.parent : null; } catch (e) {}
    if (!shell) return null;
    try {
      var m = JSON.parse(localStorage.getItem("oros-mail-data") || "null");
      return m && Array.isArray(m.accounts) && m.accounts.length ? shell : null;
    } catch (e) { return null; }
  }
  // The link by email: orOS Mail when it has an account, else mailto:.
  // remind: the reminder text (Remind in the list).
  function mailLink(it, remind) {
    var q = it.q, link = SG.signLink(origin(), it.c), d = fmtDay(it.x);
    var subject = t(remind ? "rq.remindSubject" : "rq.mailSubject", { n: q.n });
    var text = t(remind ? "rq.remindBody" : "rq.mailBody", { to: q.to, n: q.n, l: link, d: d, by: q.by });
    var shell = mailShell();
    if (shell) { closeModal(); shell.__orosOpenAt("mail", { compose: { to: q.te || "", subject: subject.slice(0, 300), body: text.slice(0, 20000) } }); return; }
    window.open("mailto:" + encodeURIComponent(q.te || "") + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(text), "_self");
  }
  // The links of the requests just sent (ids), or of one from the list.
  function linkDialog(ids) {
    var items = (Array.isArray(ids) ? ids : [ids]).map(function (id) { return loadSign().items[id]; })
      .filter(function (it) { return it && !it.gone; });
    if (!items.length) return;
    var first = items[0], d = fmtDay(first.x), many = items.length > 1 || !!first.g;
    var body = el("div", "form");
    body.appendChild(el("p", "", many ? t("rq.linksText", { d: d }) : t("rq.linkText", { to: first.q.to, d: d })));
    if (first.q.lk) body.appendChild(el("p", "hint small warn", t("rq.linkCode", { to: items.map(function (it) { return it.q.to; }).join(", ") })));
    items.forEach(function (it) {
      var q = it.q, link = SG.signLink(origin(), it.c);
      var out = textArea(link, 400, 3);
      out.readOnly = true;
      out.className = "rq-link";
      body.appendChild(field(many ? t("rq.linkFor", { to: q.to }) : t("rq.link"), out));
      var acts = el("div", "rq-acts");
      function act(label, fn, cls) { var b = el("button", "btn small" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); acts.appendChild(b); return b; }
      act(t("rq.copy"), function () { copyText(link).then(function () { showToast(t("rq.copied")); }, function () { out.select(); showToast(t("txt.noCopy")); }); }, "primary");
      act(t("rq.email"), function () { mailLink(it, false); });
      if (typeof navigator.share === "function") {
        act(t("rq.share"), function () { navigator.share({ title: t("rq.mailSubject", { n: q.n }), url: link }).catch(function () {}); });
      }
      body.appendChild(acts);
    });
    openModal(t("rq.linkH"), body, t("rq.done"), closeModal);
    $("modal-cancel").hidden = true;
  }

  // The list: status, link, take back, the answer's link, checking a PDF.
  function listDialog() {
    if (!SG) return;
    var body = el("div", "form rq-list");
    body.id = "rq-list";
    openModal(t("rq.listH"), body, t("rq.close"), closeModal);
    $("modal-cancel").hidden = true;
    listOpen = true;
    renderList();
    pollBoxes(true);
  }
  function renderList() {
    var body = $("rq-list");
    if (!body || $("modal-veil").hidden) { listOpen = false; return; }
    body.textContent = "";
    var paste = inputOf("text", "", 400);
    paste.placeholder = "https://…/scanpdf/#signed=r1.…";
    var row = el("div", "rq-paste");
    row.appendChild(field(t("rq.paste"), paste));
    var take = el("button", "btn small primary", t("rq.take"));
    take.type = "button";
    take.addEventListener("click", function () { if (paste.value.trim()) takeReply(paste.value); });
    paste.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); take.click(); } });
    row.appendChild(take);
    body.appendChild(row);
    var rows = SG.rows(loadSign(), Date.now());
    if (!rows.length) body.appendChild(el("p", "hint", t("rq.none")));
    var ul = el("ul", "rq-items");
    rows.forEach(function (r) { ul.appendChild(r.g ? groupRow(r) : itemRow(r.it)); });
    body.appendChild(ul);
    var vb = el("button", "btn small", t("rq.verify"));
    vb.type = "button";
    vb.addEventListener("click", verifyPick);
    body.appendChild(vb);
    var vr = el("p", "hint small rq-verified");
    vr.id = "rq-verified"; vr.hidden = true;
    vr.setAttribute("aria-live", "polite");
    body.appendChild(vr);
  }
  function itemRow(it) {
    var q = it.q, li = el("li", "rq-item rq-" + it.status);
    li.appendChild(el("span", "rq-name", q.n));
    li.appendChild(el("span", "rq-to", t("rq.toLine", { to: q.to + (q.te ? " <" + q.te + ">" : "") })));
    var st = it.status, nm = it.got ? (it.got.nm || q.to) : q.to;
    var line = st === "waiting" ? t("rq.st.waiting", { d: fmtDay(it.x) }) : st === "expired" ? t("rq.st.expired", { d: fmtDay(it.x) }) :
               st === "revoked" ? t("rq.st.revoked") : t("rq.st." + st, { nm: nm, d: fmtDay(it.got.at) });
    li.appendChild(el("span", "rq-st", line));
    if (it.got && it.got.why) li.appendChild(el("span", "rq-why", t("rq.why", { why: it.got.why })));
    var acts = el("div", "rq-acts");
    function act(label, fn, cls) { var b = el("button", "btn small" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); acts.appendChild(b); return b; }
    if (st === "waiting" && it.b) li.appendChild(el("span", "rq-why", t("rq.auto")));
    if (st === "waiting") {
      act(t("rq.copyLink"), function () { linkDialogFromList(it.id); });
      act(t("rq.remind"), function () { mailLink(it, true); });
      var rv = act(t("rq.revoke"), function () {
        if (!rv.classList.contains("sure")) { rv.classList.add("sure"); rv.textContent = t("rq.revokeSure"); return; }
        revokeItem(it.id);
      }, "danger");
    }
    if (st === "signed" && it.got.pf) {
      act(t("rq.open"), function () { closeModal(); addPaths([it.got.pf]); });
      act(t("rq.saveCopy"), function () {
        var fs = fsApi();
        if (!fs) return;
        fs.readBlob(it.got.pf).then(function (b) { return saveBlob(b, SG.signedName(q.n)); }, function () { showToast(t("err.read")); });
      });
    }
    if (st !== "waiting") act(t("rq.remove"), function () { dropBox(it); saveSign(SG.remove(loadSign(), it.id, Date.now())); renderList(); });
    li.appendChild(acts);
    return li;
  }
  function linkDialogFromList(id) { closeModal(); linkDialog([id]); }
  // One document sent to several signers: one row, a line per signer.
  function groupRow(r) {
    var items = r.items, q = items[0].q, st = r.status, li = el("li", "rq-item rq-group rq-" + st);
    var signed = items.filter(function (it) { return it.status === "signed"; });
    var no = items.filter(function (it) { return it.status === "declined"; })[0];
    var all = items[0].all, last = signed.reduce(function (m, it) { return Math.max(m, it.got.at); }, 0);
    li.appendChild(el("span", "rq-name", q.n));
    var line = st === "waiting" ? t("rq.g.waiting", { k: signed.length, n: items[0].g.n, d: fmtDay(items[0].x) }) :
               st === "signed" ? t("rq.g.signed", { d: fmtDay(all ? all.at : last) }) :
               st === "declined" ? t("rq.st.declined", { nm: no.got.nm || no.q.to, d: fmtDay(no.got.at) }) :
               st === "revoked" ? t("rq.st.revoked") : t("rq.st.expired", { d: fmtDay(items[0].x) });
    li.appendChild(el("span", "rq-st", line));
    if (no && no.got.why) li.appendChild(el("span", "rq-why", t("rq.why", { why: no.got.why })));
    var ul = el("ul", "rq-people");
    items.forEach(function (it) {
      var p = el("li", "rq-person rq-" + it.status);
      var who = it.q.to + (it.q.te ? " <" + it.q.te + ">" : "");
      p.appendChild(el("span", "rq-to", it.got ? t("rq.p." + it.got.st, { to: who, d: fmtDay(it.got.at) }) :
                                         t("rq.p." + (it.status === "waiting" ? "waiting" : "closed"), { to: who })));
      if (it.status === "waiting" && st === "waiting") {
        var acts = el("div", "rq-acts");
        [[t("rq.copyLink"), function () { linkDialogFromList(it.id); }], [t("rq.remind"), function () { mailLink(it, true); }]].forEach(function (a) {
          var b = el("button", "btn small", a[0]);
          b.type = "button"; b.addEventListener("click", a[1]); acts.appendChild(b);
        });
        p.appendChild(acts);
      }
      ul.appendChild(p);
    });
    li.appendChild(ul);
    if (st === "waiting" && items.some(function (it) { return it.b && it.status === "waiting"; })) li.appendChild(el("span", "rq-why", t("rq.auto")));
    var acts = el("div", "rq-acts");
    function act(label, fn, cls) { var b = el("button", "btn small" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); acts.appendChild(b); return b; }
    if (st === "waiting") {
      var rv = act(t("rq.revoke"), function () {
        if (!rv.classList.contains("sure")) { rv.classList.add("sure"); rv.textContent = t("rq.revokeSure"); return; }
        items.forEach(function (it) { if (it.status === "waiting") revokeItem(it.id); });
      }, "danger");
    }
    if (st === "signed" && all && all.pf) {
      act(t("rq.open"), function () { closeModal(); addPaths([all.pf]); });
      act(t("rq.saveCopy"), function () {
        var fs = fsApi();
        if (!fs) return;
        fs.readBlob(all.pf).then(function (b) { return saveBlob(b, SG.signedName(q.n)); }, function () { showToast(t("err.read")); });
      });
    }
    if (st === "signed" && !all) act(t("rq.makeAll"), function () { buildAll(r.g, true); }, "primary");
    if (st !== "waiting") {
      act(t("rq.remove"), function () {
        var s0 = loadSign();
        items.forEach(function (it) { dropBox(it); s0 = SG.remove(s0, it.id, Date.now()); });
        saveSign(s0);
        renderList();
      });
    }
    li.appendChild(acts);
    return li;
  }
  function revokeItem(id) {
    var it = loadSign().items[id];
    if (!it) return;
    var done = function () { saveSign(SG.setRevoked(loadSign(), id, Date.now())); renderList(); };
    dropBox(it);
    if (!it.d) { done(); return; }
    RL.revoke(id, it.d).then(done, function () { showToast(t("rq.revokeFail")); });
  }

  // An answer: its link pasted here, or opened (…/scanpdf/#signed=…).
  function takeReplyFromUrl() {
    var h = "";
    try { h = String(location.hash || ""); } catch (e) {}
    if (!/^#signed=/.test(h)) return;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    setTimeout(function () { takeReply(h); }, 150);
  }
  var taking = false;
  function takeReply(text) {
    if (!SG || !RL || taking) return;
    var code = SG.replyCode(text);
    if (!code) { showToast(t("rq.badReply")); return; }
    taking = true;
    showBusy(t("rq.opening"));
    RL.open(code).then(function (r) { return useReply(r, ""); })
      .then(function () { taking = false; hideBusy(); }, replyFailed);
  }
  function replyFailed(e) {
    taking = false;
    hideBusy();
    var c = e && e.code;
    showToast(t(c === "net" ? "rq.err.net" : ["replyGone", "notMine", "noOriginal", "badReply"].indexOf(c) >= 0 ? "rq." + c : "rq.err.bad"));
  }
  // An opened answer (from its link, or from the reply box of item
  // `want`): the signed PDF made and kept, the item closed.
  function useReply(r, want) {
    if (r.error) throw codeErr(r.error === "gone" ? "replyGone" : r.error === "net" ? "net" : "badReply");
    var d = r.e && r.e.k === "signed" && r.e.d && typeof r.e.d === "object" ? r.e.d : null;
    var it = d && typeof d.rq === "string" ? loadSign().items[d.rq] : null;
    if (!d) throw codeErr("badReply");
    if (want && d.rq !== want) throw codeErr("notMine");
    if (!it || it.gone) throw codeErr("notMine");
    if (it.got) { hideBusy(); showToast(t("rq.already")); return; }
    var reply = SG.cleanReply(d, it.q);
    if (!reply) throw codeErr("badReply");
    return SG.sha256(SG.canon(reply)).then(function (rh) {
      if (reply.st === "declined") return finish(it, { at: Date.now(), st: "declined", nm: reply.nm, why: reply.why, rh: rh });
      showBusy(t("rq.building"));
      if (it.g) return groupReply(it, reply, rh);
      return original(it).then(function (bytes) {
        return signedPdf(bytes, it, reply);
      }).then(function (signed) {
        return SG.sha256(signed).then(function (hf) {
          return writeToFiles(new Blob([signed], { type: "application/pdf" }), signDir(), SG.signedName(it.q.n)).then(function (pf) {
            return finish(it, { at: Date.now(), st: "signed", nm: reply.nm, rh: rh, hf: hf, pf: pf });
          }, function () {
            finish(it, { at: Date.now(), st: "signed", nm: reply.nm, rh: rh, hf: hf }, true);
            return saveBlob(new Blob([signed], { type: "application/pdf" }), SG.signedName(it.q.n));
          });
        });
      });
    });
  }

  // One of several signers answered: the answer kept in Files (the
  // PDF signed by all is made from the answers once they are all in),
  // the hash of that signer's own signed copy kept to check it later.
  function groupReply(it, reply, rh) {
    var json = SG.canon(reply), ap = "";
    var name = C.cleanName(it.q.n + " - " + it.q.to).replace(/[.\s]+$/, "") + ".json";
    return writeToFiles(new Blob([json], { type: "application/json" }), signDir() + "/" + ANSWERS_DIR, name).then(function (p) { ap = p; }, function () {})
      .then(function () {
        return original(it).then(function (bytes) { return signedPdf(bytes, it, reply); }).then(SG.sha256, function () { return ""; });
      }).then(function (hf) {
        var got = { at: Date.now(), st: "signed", nm: reply.nm, rh: rh };
        if (hf) got.hf = hf;
        if (ap) got.ap = ap;
        finish(it, got, !ap);
        return buildAll(it.g.id, false);
      });
  }
  // The PDF signed by everyone in group gid, once all have signed:
  // the original with every signer's fields, one certificate for all
  // and every signing record attached. Each answer must hash to the
  // rh kept when it came in. ask: asked from the list (say why not).
  var buildingAll = {};
  function buildAll(gid, ask) {
    var items = SG.groupItems(loadSign(), gid);
    if (buildingAll[gid] || !items.length || items[0].all) return Promise.resolve();
    if (items.length !== items[0].g.n || items.some(function (it) { return !it.got || it.got.st !== "signed"; })) return Promise.resolve();
    var fs = fsApi();
    if (!fs || items.some(function (it) { return !it.got.ap; })) { if (ask) showToast(t("rq.allFail")); return Promise.resolve(); }
    buildingAll[gid] = true;
    showBusy(t("rq.building"));
    var lib = window.PDFLib, parts = [], bytes = null;
    return Promise.all(items.map(function (it) {
      return fs.readBlob(it.got.ap).then(function (b) { return b.text(); }).then(function (txt) {
        var reply = SG.cleanReply(JSON.parse(txt), it.q);
        if (!reply) throw codeErr("badReply");
        return SG.sha256(SG.canon(reply)).then(function (h) {
          if (h !== it.got.rh) throw codeErr("badReply");
          return { it: it, q: it.q, reply: reply };
        });
      });
    })).then(function (ps) {
      parts = ps;
      return original(items[0]);
    }).then(function (b) {
      bytes = b;
      return Promise.all([pdfFont(), OPS.load(lib, bytes), Promise.all(parts.map(function (p) { return SG.record(p.it.id, p.q, p.reply, {}); }))]);
    }).then(function (a) {
      var font = a[0], loaded = a[1], outs = a[2];
      if (loaded.err) throw codeErr("noOriginal");
      var rec = SG.recordAll(outs), at = parts.reduce(function (m, p) { return Math.max(m, p.reply.at); }, 0);
      return OPS.stamp(lib, bytes, SG.stampAll(parts, OPS.pageGeoms(lib, loaded.doc)), { font: font, cert: SG.certAll(outs),
        attach: { name: "signing-record.json", bytes: new TextEncoder().encode(rec.json), at: at, description: "orOS signing record" } });
    }).then(function (signed) {
      return SG.sha256(signed).then(function (hf) {
        var blob = new Blob([signed], { type: "application/pdf" });
        return writeToFiles(blob, signDir(), SG.signedName(items[0].q.n)).then(function (pf) {
          saveSign(SG.setAll(loadSign(), gid, { at: Date.now(), hf: hf, pf: pf }));
          showToast(t("rq.gotAll", { dir: shortDir(signDir()) }));
        }, function () {
          saveSign(SG.setAll(loadSign(), gid, { at: Date.now(), hf: hf }));
          return saveBlob(blob, SG.signedName(items[0].q.n));
        });
      });
    }).then(function () {
      buildingAll[gid] = false;
      hideBusy();
      if (listOpen) renderList();
    }, function (e) {
      buildingAll[gid] = false;
      hideBusy();
      try { console.error("[orOS] scanpdf signed by all:", e); } catch (x) {}
      showToast(t(e && e.code === "noOriginal" ? "rq.noOriginal" : "rq.allFail"));
    });
  }

  // Reply boxes: answers that came back on their own. Asked about when
  // the app opens, when it comes back to the front and when the list
  // opens, at most every POLL_MS; one call for all waiting requests.
  var POLL_MS = 120000, lastPoll = 0, polling = false, quietTake = false;
  function pollBoxes(force) {
    if (!SG || !RL || !RL.poll || polling || taking) return;
    var now = Date.now();
    if (!force && now - lastPoll < POLL_MS) return;
    var want = SG.boxesToPoll(loadSign(), now);
    if (!want.length) return;
    lastPoll = now;
    polling = true;
    RL.poll(want).then(function (st) {
      var ready = want.filter(function (b) { return st[b.id] === "ready"; });
      function next() {
        var b = ready.shift();
        if (!b) return null;
        taking = true; quietTake = true;
        return RL.takeBox(b).then(function (r) {
          return useReply(r, b.item);
        }).then(function () {
          taking = false; quietTake = false; hideBusy();
        }, function (e) {
          taking = false; quietTake = false; hideBusy();
          if (!(e && e.code === "net")) replyFailed(e);
        }).then(next);
      }
      return next();
    }).then(function () { polling = false; }, function () { polling = false; });
  }
  // The reply box goes from the relay (answered, taken back, removed).
  function dropBox(it) {
    if (it && it.b && RL && RL.revoke) RL.revoke(it.b.id, it.b.r).then(null, function () {});
  }
  // Received: kept in the list, the request taken off the relay.
  function finish(it, got, notSaved) {
    saveSign(SG.setGot(loadSign(), it.id, got));
    if (got.st === "signed") signedEvent(it, got);
    if (it.d) RL.revoke(it.id, it.d).then(null, function () {});
    dropBox(it);
    var nm = got.nm || it.q.to;
    if (it.g && got.st === "signed") {
      var k = SG.groupItems(loadSign(), it.g.id).filter(function (x) { return x.got && x.got.st === "signed"; }).length;
      showToast(t("rq.gotOne", { nm: nm, k: k, n: it.g.n }));
    } else showToast(got.st === "declined" ? t("rq.gotDeclined", { nm: nm }) :
              notSaved ? t("rq.gotNotSaved", { nm: nm }) : t("rq.gotSigned", { nm: nm, dir: shortDir(signDir()) }));
    if (listOpen) renderList(); else if (!quietTake) listDialog();
  }
  // BR-EV-2: an answer opened HERE that signs a request is an
  // Automations signal (scanpdf.signed, key scanpdf:<request>, text
  // "document · signer"); the other devices see the request closed by
  // sync, not as a signal.
  function signedEvent(it, got) {
    var ev = null;
    try { ev = window.parent && window.parent !== window ? window.parent.orosEvents : null; } catch (e) { ev = null; }
    if (!ev || typeof ev.emit !== "function") return;
    var said = [it.q && it.q.n, got.nm || (it.q && it.q.to)].filter(Boolean).join(" \u00b7 ");
    setTimeout(function () { try { ev.emit("scanpdf.signed", "scanpdf:" + it.id, said); } catch (e) {} }, 0);
  }
  // The original as sent: from Files, else from the request link while
  // it is still there; it must hash to what the request says.
  function original(it) {
    var fs = fsApi();
    var fromFiles = it.p && fs ? fs.readBlob(it.p).then(function (b) { return b.arrayBuffer(); }).then(function (ab) {
      var bytes = new Uint8Array(ab);
      return SG.sha256(bytes).then(function (h) { return h === it.q.h ? bytes : null; });
    }, function () { return null; }) : Promise.resolve(null);
    return fromFiles.then(function (bytes) {
      if (bytes) return bytes;
      if (it.q.lk) throw codeErr("noOriginal");
      return RL.open(it.c).then(function (r) {
        if (r.error || !r.bin) throw codeErr("noOriginal");
        var b = new Uint8Array(r.bin);
        return SG.sha256(b).then(function (h) { if (h !== it.q.h) throw codeErr("noOriginal"); return b; });
      });
    });
  }
  // The same PDF the signer made and kept (sign.js makeSigned).
  function signedPdf(bytes, it, reply) {
    var lib = window.PDFLib;
    return Promise.all([pdfFont(), OPS.load(lib, bytes), SG.record(it.id, it.q, reply, {})]).then(function (a) {
      var font = a[0], loaded = a[1], out = a[2];
      if (loaded.err) throw codeErr("noOriginal");
      return OPS.stamp(lib, bytes, SG.stampItems(it.q, reply, OPS.pageGeoms(lib, loaded.doc)), { font: font, cert: SG.cert(out),
        attach: { name: "signing-record.json", bytes: new TextEncoder().encode(out.json), at: reply.at, description: "orOS signing record" } });
    });
  }

  // Check a signed PDF: is it one of these, unchanged?
  function verifyPick() {
    var acc = ".pdf,application/pdf", dlg = dialogHost();
    function go(f) {
      if (!f) return;
      readBytes(f).then(function (bytes) { return SG.sha256(bytes); }).then(function (h) {
        var hit = null, kind = "none";
        SG.list(loadSign(), Date.now()).forEach(function (it) {
          if (hit) return;
          if (it.all && it.all.hf === h) { hit = it; kind = "all"; }
          else if (it.got && it.got.hf === h) { hit = it; kind = "signed"; }
          else if (it.q.h === h) { hit = it; kind = "original"; }
        });
        var out = $("rq-verified");
        if (!out) return;
        out.hidden = false;
        var names = hit && hit.g ? SG.groupItems(loadSign(), hit.g.id).map(function (x) { return x.got && x.got.nm || x.q.to; }).join(", ") : "";
        out.textContent = !hit ? t("rq.v.none") : kind === "all" ? t("rq.v.all", { n: hit.q.n, nm: names, d: fmtDay(hit.all.at) }) : kind === "signed" ?
          t("rq.v.signed", { n: hit.q.n, nm: hit.got.nm || hit.q.to, d: fmtDay(hit.got.at) }) : t("rq.v.original", { n: hit.q.n, to: hit.q.to });
      }, function () { showToast(t("err.read")); });
    }
    if (dlg && typeof dlg.openFiles === "function") { dlg.openFiles(acc).then(function (files) { go(files && files[0]); }); return; }
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = acc;
    inp.addEventListener("change", function () { go(inp.files && inp.files[0]); });
    inp.click();
  }

  // ---------- 8. Toast + busy ----------
  var toastTimer = null, toastShown = false;
  function showToast(msg) {
    var tEl = $("toast");
    tEl.textContent = msg;
    tEl.classList.add("show");
    toastShown = true;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { tEl.classList.remove("show"); }, 3600);
  }
  function errToast(key, name, size) { showToast(t(key, { name: name, size: size || "" })); }
  function say(msg) { $("live").textContent = msg; }
  var busyTimer = null;
  // Shown only when the work takes a moment, so quick steps don't flash.
  function showBusy(text) {
    $("busy-text").textContent = text;
    if ($("busy").hidden && !busyTimer) {
      busyTimer = setTimeout(function () { busyTimer = null; $("busy").hidden = false; }, 250);
    }
  }
  function hideBusy() {
    clearTimeout(busyTimer); busyTimer = null;
    $("busy").hidden = true;
  }
  function isBusy() { return !!busyTimer || !$("busy").hidden; }

  // ---------- 9. Keyboard (Contract Β) ----------
  function wireKeyboard() {
    // Contract Β: forward Ctrl+Alt+Shift shortcuts to the shell (capture)
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts &&
            typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    document.addEventListener("keydown", function (e) {
      if (!$("modal-veil").hidden) {
        if (e.key === "Escape") { e.preventDefault(); closeModal(); }
        else if (e.key === "Enter" && e.target.tagName !== "BUTTON" && modalOk && !$("modal-ok").disabled) { e.preventDefault(); modalOk(); }
        else if (e.key === "Tab") trapTab(e);
        return;
      }
      if (isBusy()) {
        if (e.key === "Escape" && ocrJob) { e.preventDefault(); stopReading(); }
        return;
      }
      if (ed && edKey(e)) return;
      if (sc && scKey(e)) return;
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      var mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (mod && !e.shiftKey && e.code === "KeyO") { e.preventDefault(); pickFiles(); return; }
      if (typing || !pages.length) return;
      if (mod && !e.shiftKey && e.code === "KeyS") { e.preventDefault(); saveDialog(false); }
      else if (mod && !e.shiftKey && e.code === "KeyZ") { e.preventDefault(); actUndo(); }
      else if (mod && ((e.shiftKey && e.code === "KeyZ") || (!e.shiftKey && e.code === "KeyY"))) { e.preventDefault(); actRedo(); }
      else if (mod && !e.shiftKey && e.code === "KeyA") { e.preventDefault(); selectAll(); }
      else if (e.key === "Delete" || e.key === "Backspace") {
        var k = selKeys();
        if (!k.length) { var f = focusedKey(); if (f) k = [f]; }
        if (k.length) { e.preventDefault(); actDelete(k); }
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        var fk = focusedKey();
        if (!fk) return;
        e.preventDefault();
        var d = e.key === "ArrowLeft" ? -1 : 1;
        if (mod) {
          // Ctrl+Arrow moves the focused page (with the selection when it is in it)
          var keys = sel[fk] ? selKeys() : [fk];
          edit(C.moveStep(pages, keys, d));
          refocus(fk);
          say(t("live.moved", { to: indexOf(fk) + 1 }));
        } else {
          var i = indexOf(fk) + d;
          if (i >= 0 && i < pages.length) refocus(pages[i].key);
        }
      } else if ((e.key === "e" || e.key === "E") && !mod && !e.altKey && focusedKey()) {
        e.preventDefault();
        openEditor(focusedKey());
      } else if (e.key === "Escape" && selKeys().length) {
        sel = {}; renderSel();
      }
    });
  }
  function focusedKey() {
    var a = document.activeElement;
    return a && a.classList && a.classList.contains("card-main") ? a.getAttribute("data-key") : null;
  }
  function refocus(key) {
    var b = document.querySelector('#grid button[data-key="' + key + '"]');
    if (b) { b.focus(); b.scrollIntoView({ block: "nearest" }); }
  }
  function trapTab(e) { trapIn($("modal"), e); }
  function trapIn(box, e) {
    var f = [].filter.call(box.querySelectorAll("input, select, button, [tabindex='0']"), function (n) {
      return !n.disabled && n.offsetParent !== null;
    });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ---------- 10. Palette + deep link ----------
  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim",
                  "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
                  "--panel-bg", "--border", "--shadow", "--danger"];

  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme",
        pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        var val = cs.getPropertyValue(v).trim();
        if (val) document.documentElement.style.setProperty(v, val);
      });
    } catch (e) { /* standalone */ }
  }

  function watchPalette() {
    try {
      new MutationObserver(inheritPalette).observe(
        window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] }
      );
    } catch (e) { /* standalone */ }
  }

  // { paths } from Files, { openFile: { token } } from the shell,
  // { files: [File] } from a direct call on this window.
  function openTarget(target) {
    if (!target || typeof target !== "object") return;
    if (Array.isArray(target.files)) {
      var files = target.files.filter(function (f) { return f && typeof f.name === "string" && typeof f.size === "number"; });
      if (files.length) addFiles(files);
    }
    // { openFiles: [{ token }] }: several PDFs or pictures shared with
    // the single app at once (fileopen.js deliverAll).
    if (Array.isArray(target.openFiles)) {
      var got = [];
      target.openFiles.slice(0, 10).forEach(function (o) {
        try {
          var pw = parentWin(), ff = o && typeof o.token === "string" && pw && typeof pw.__orosTakeFile === "function" ? pw.__orosTakeFile(o.token.slice(0, 200)) : null;
          if (ff) got.push(ff);
        } catch (e) {}
      });
      if (got.length) addFiles(got);
    }
    var tg = C.parseTarget(target);
    if (tg.token) {
      try {
        var p = parentWin(), f = p && typeof p.__orosTakeFile === "function" ? p.__orosTakeFile(tg.token) : null;
        if (f) addFiles([f]);
      } catch (e) {}
    }
    if (tg.paths.length) addPaths(tg.paths);
    if (typeof target.signed === "string") setTimeout(function () { takeReply(target.signed); }, 0);
    if (target.signList) setTimeout(function () { listDialog(); }, 0);
    if (target.signNew) setTimeout(function () { if (pages.length) requestDialog(); else listDialog(); }, 0);
  }
  window.__orosOpenAt = function (target) { openTarget(target); };

  // ---------- 11. Wiring & boot ----------
  function applyI18n() {
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) {
      n.textContent = t(n.getAttribute("data-i18n"));
    });
    document.title = t("app.name") + " · orOS";
    var btns = { "undo-btn": ["undo", "btn.undo"], "redo-btn": ["redo", "btn.redo"], "add-btn": ["plus", "btn.addIcon"],
                 "clear-btn": ["clear", "btn.clear"], "scan-btn": ["camera", "btn.scanIcon"], "sel-all": ["all", "btn.selAll"], "sel-left": ["left", "btn.left"],
                 "sel-right": ["right", "btn.right"], "sel-rotl": ["rotl", "btn.rotl"], "sel-rotr": ["rotr", "btn.rotr"],
                 "sel-dup": ["dup", "btn.dup"], "sel-extract": ["extract", "btn.extract"],
                 "sel-del": ["del", "btn.del"], "ed-prev": ["left", "ed.prev"], "ed-next": ["right", "ed.next"],
                 "ed-cancel": ["close", "btn.close"], "sc-close": ["close", "sc.close"], "sc-photos": ["image", "sc.photos"],
                 "sc-torch": ["torch", "sc.torchOn"], "sc-rotl": ["rotl", "btn.rotl"], "sc-rotr": ["rotr", "btn.rotr"],
                 "sc-del": ["del", "sc.delete"], "req-btn": ["sign", "btn.requests"] };
    Object.keys(btns).forEach(function (id) {
      $(id).innerHTML = ICON[btns[id][0]];
      setLabel($(id), t(btns[id][1]));
    });
    [["ed-sig", "sig", "ed.sig"], ["ed-text", "text", "ed.text"], ["ed-date", "date", "ed.date"],
     ["ed-shape", "shape", "ed.shape"], ["ed-pen", "pen", "ed.pen"], ["ed-marker", "marker", "ed.marker"],
     ["ed-cover", "cover", "ed.cover"], ["ed-pic", "image", "ed.pic"], ["ed-fill", "fill", "ed.fill"],
     ["ed-field", "field", "ed.field"], ["ed-req", "tick", "ed.req"], ["ed-who", "sign", "ed.who"],
     ["ed-unstroke", "undo", "ed.unstroke"],
     ["ed-all", "copy", "ed.all"], ["ed-del", "del", "ed.del"]].forEach(function (b) {
      $(b[0]).innerHTML = ICON[b[1]];
      $(b[0]).appendChild(el("span", "", t(b[2])));
      setLabel($(b[0]), t(b[2]));
    });
    $("ed-input").setAttribute("aria-label", t("ed.textLabel"));
    setLabel($("sc-shoot"), t("sc.shoot"));
    $("sc-auto-l").title = t("sc.autoHint");
    [].forEach.call(document.querySelectorAll(".sc-h"), function (b) { setLabel(b, t("sc.corner." + b.getAttribute("data-i"))); });
    $("ed-colors").setAttribute("aria-label", t("ed.color"));
    [].forEach.call($("ed-colors").children, function (b) { setLabel(b, t("color." + b.getAttribute("data-color"))); });
    $("ed-shapes").setAttribute("aria-label", t("ed.shapes"));
    [].forEach.call($("ed-shapes").children, function (b) {
      var k = b.getAttribute("data-k");
      b.innerHTML = ICON[k === "check" ? "tick" : k];
      b.appendChild(el("span", "", t("shape." + k)));
      setLabel(b, t("shape." + k));
    });
    $("ed-fieldkinds").setAttribute("aria-label", t("ed.fields"));
    [].forEach.call($("ed-fieldkinds").children, function (b) {
      var k = b.getAttribute("data-f");
      b.textContent = t("fld." + k);
      setLabel(b, t("fld." + k));
    });
    $("ed-widths").setAttribute("aria-label", t("ed.width"));
    [].forEach.call($("ed-widths").children, function (b) {
      setLabel(b, t("width." + ["thin", "mid", "thick"][Number(b.getAttribute("data-w"))]));
    });
  }

  var dragDepth = 0;
  function hasFiles(e) {
    var ty = e.dataTransfer && e.dataTransfer.types;
    return !!ty && [].indexOf.call(ty, "Files") !== -1;
  }
  function onDrop(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    $("drag-veil").hidden = true;
    var files = e.dataTransfer.files;
    if (files && files.length) addFiles(files);
  }

  function wire() {
    $("add-files").addEventListener("click", pickFiles);
    $("add-more").addEventListener("click", pickFiles);
    $("add-btn").addEventListener("click", pickFiles);
    $("clear-btn").addEventListener("click", clearDialog);
    $("undo-btn").addEventListener("click", actUndo);
    $("redo-btn").addEventListener("click", actRedo);
    $("sel-all").addEventListener("click", selectAll);
    $("sel-left").addEventListener("click", function () { actMove(-1); });
    $("sel-right").addEventListener("click", function () { actMove(1); });
    $("sel-rotl").addEventListener("click", function () { actRotate(-90); });
    $("sel-rotr").addEventListener("click", function () { actRotate(90); });
    $("sel-dup").addEventListener("click", actDup);
    $("sel-extract").addEventListener("click", function () { saveDialog(true); });
    $("sel-del").addEventListener("click", function () { actDelete(); });
    $("save-btn").addEventListener("click", function () { saveDialog(false); });
    $("split-btn").addEventListener("click", splitDialog);
    $("opt-btn").addEventListener("click", optionsDialog);
    $("text-btn").addEventListener("click", readDialog);
    $("busy-stop").addEventListener("click", stopReading);
    window.addEventListener("pagehide", dropWorker);
    wireScanner();
    $("ed-cancel").addEventListener("click", cancelEditor);
    $("ed-done").addEventListener("click", function () { closeEditor(true); });
    $("ed-prev").addEventListener("click", function () { edGo(-1); });
    $("ed-next").addEventListener("click", function () { edGo(1); });
    $("ed-sig").addEventListener("click", function () { endDraw(); showShapes(false); addSig(); });
    $("ed-text").addEventListener("click", function () { endDraw(); showShapes(false); addText(t("ed.newText"), 0.03, 0.5, 0.5, true); });
    $("ed-date").addEventListener("click", function () { endDraw(); showShapes(false); addText(today(), 0.025, 0.3, 0.84, false); });
    $("ed-shape").addEventListener("click", function () { endDraw(); showShapes($("ed-shapes").hidden); });
    [].forEach.call($("ed-shapes").children, function (b) {
      b.addEventListener("click", function () { if (ed) addShape(b.getAttribute("data-k")); });
    });
    $("ed-pen").addEventListener("click", function () { if (ed) startDraw("pen"); });
    $("ed-marker").addEventListener("click", function () { if (ed) startDraw("marker"); });
    $("ed-cover").addEventListener("click", function () { endDraw(); showShapes(false); addCover(); });
    $("ed-pic").addEventListener("click", function () { showShapes(false); showFields(false); addPic(); });
    $("ed-field").addEventListener("click", function () { endDraw(); showFields($("ed-fieldkinds").hidden); });
    [].forEach.call($("ed-fieldkinds").children, function (b) {
      b.addEventListener("click", function () { if (ed) addField(b.getAttribute("data-f")); });
    });
    $("ed-req").addEventListener("click", function () {
      var o = ed && ed.sel ? ovById(ed.sel) : null;
      if (!o || o.t !== "field") return;
      o.req = !o.req;
      touched();
      var n = ovNode(o.id);
      n.querySelector(".ov-fld").textContent = fieldText(o);
      n.setAttribute("aria-label", ovLabel(o));
      syncProps();
    });
    // Who fills this field in: signer 1, 2, … (one more than the
    // highest so far, at most MAX_SIGNERS), then back to 1.
    $("ed-who").addEventListener("click", function () {
      var o = ed && ed.sel ? ovById(ed.sel) : null;
      if (!o || o.t !== "field") return;
      var top = Math.min(C.MAX_SIGNERS, docSigners(o) + 1), next = (o.s || 1) + 1;
      if (next > top) next = 1;
      if (next > 1) o.s = next; else delete o.s;
      touched();
      drawLayer();
      var n = ovNode(o.id);
      if (n) n.focus();
    });
    $("ask-btn").addEventListener("click", requestDialog);
    $("req-btn").addEventListener("click", function () { listDialog(); });
    $("req-open").addEventListener("click", function () { listDialog(); });
    $("ed-unstroke").addEventListener("click", unstroke);
    $("ed-fill").addEventListener("click", function () {
      var o = ed && ed.sel ? ovById(ed.sel) : null;
      if (!o || o.t !== "shape") return;
      o.fill = !o.fill;
      if (!o.fill && !o.sw) o.sw = WIDTHS.shape[1];
      touched();
      var n = ovNode(o.id);
      placeOv(n, o);
      n.setAttribute("aria-label", ovLabel(o));
      syncProps();
    });
    [].forEach.call($("ed-widths").children, function (b) {
      b.addEventListener("click", function () {
        if (!ed) return;
        var i = Number(b.getAttribute("data-w"));
        if (ed.draw) ed.draw.sw = (ed.draw.op < 1 ? WIDTHS.marker : WIDTHS.pen)[i];
        var o = ed.draw ? (ed.draw.id ? ovById(ed.draw.id) : null) : ed.sel ? ovById(ed.sel) : null;
        if (o && (o.t === "shape" || o.t === "ink")) {
          o.sw = widthSet(o)[i];
          touched();
          placeOv(ovNode(o.id), o);
        }
        syncProps();
      });
    });
    $("ed-del").addEventListener("click", function () { if (ed && ed.sel) removeOv(ed.sel); });
    $("ed-all").addEventListener("click", function () { if (ed && ed.sel) ovToAll(ed.sel); });
    $("ed-input").addEventListener("input", function () {
      var o = ed && ed.sel ? ovById(ed.sel) : null;
      if (!o || o.t !== "text") return;
      o.text = $("ed-input").value.slice(0, 200);
      touched();
      var n = ovNode(o.id);
      if (n) { n.querySelector(".ov-txt").textContent = o.text; n.setAttribute("aria-label", t("ed.itemText", { text: o.text })); }
    });
    $("ed-input").addEventListener("change", function () {
      // an empty text goes away
      var o = ed && ed.sel ? ovById(ed.sel) : null;
      if (o && o.t === "text" && !o.text.trim()) removeOv(o.id);
    });
    [].forEach.call($("ed-colors").children, function (b) {
      b.addEventListener("click", function () {
        if (!ed) return;
        var col = b.getAttribute("data-color");
        if (ed.draw) ed.draw.color = col;
        var o = ed.draw ? (ed.draw.id ? ovById(ed.draw.id) : null) : ed.sel ? ovById(ed.sel) : null;
        if (o && o.t !== "img") {
          o.color = col;
          touched();
          placeOv(ovNode(o.id), o);
        }
        syncProps();
      });
    });
    var layer = $("ed-layer");
    layer.addEventListener("pointerdown", onOvDown);
    layer.addEventListener("pointermove", onOvMove);
    layer.addEventListener("pointerup", onOvUp);
    layer.addEventListener("pointercancel", onOvUp);
    layer.addEventListener("focusin", function (e) {
      var n = e.target.closest && e.target.closest(".ov");
      if (n && ed && ed.sel !== n.getAttribute("data-id")) selectOv(n.getAttribute("data-id"));
    });
    var resizeT = null;
    window.addEventListener("resize", function () {
      clearTimeout(resizeT);
      resizeT = setTimeout(function () { if (ed) showEdPage(); }, 150);
    });
    $("modal-cancel").addEventListener("click", closeModal);
    $("modal-ok").addEventListener("click", function () { if (modalOk) modalOk(); });
    $("modal-veil").addEventListener("click", function (e) { if (e.target === $("modal-veil")) closeModal(); });

    var grid = $("grid");
    grid.addEventListener("click", function (e) {
      if (suppressClick) return;
      var pen = e.target.closest && e.target.closest(".pen");
      if (pen) { openEditor(pen.getAttribute("data-key")); return; }
      var b = e.target.closest && e.target.closest(".card-main");
      if (b) toggle(b.getAttribute("data-key"), e.shiftKey);
    });
    grid.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("pointermove", onPointerMove, { passive: false });
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", function (e) {
      if (drag && e.pointerId === drag.id) { drag.at = -1; onPointerUp(e); }
    });
    // A native drag of the canvas would fight our own
    grid.addEventListener("dragstart", function (e) { e.preventDefault(); });

    document.addEventListener("dragenter", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      $("drag-veil").hidden = false;
    });
    document.addEventListener("dragover", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });
    document.addEventListener("dragleave", function () {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) $("drag-veil").hidden = true;
    });
    document.addEventListener("drop", onDrop);
    window.addEventListener("beforeunload", function (e) {
      if (isBusy()) { e.preventDefault(); e.returnValue = ""; }
    });
    wireKeyboard();
  }

  function boot() {
    loadPrefs();
    applyI18n();
    inheritPalette();
    wire();
    watchPalette();
    renderAll();
    registerSignSlice();
    if (!window.PDFLib || !OPS) showToast(t("err.build"));
    try {
      var p = parentWin();
      if (p && typeof p.__orosTakeTarget === "function") {
        var pending = p.__orosTakeTarget("scanpdf");
        if (pending) openTarget(pending);
      }
    } catch (e) {}
    takeReplyFromUrl();
    setTimeout(function () { pollBoxes(false); }, 2500);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") pollBoxes(false); });
  }

  boot();
})();
