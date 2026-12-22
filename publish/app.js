// ============================================================
// orOS Publishing — the app inside the shell frame (wave P1)
// A desk for a small publisher: every title with its formats,
// ISBNs, prices, sizes and texts in one place, the house's ISBN
// blocks with the next free number, and book barcodes (EAN-13).
// Later waves send a title to the shop, Stock, Layout (cover),
// Newsletter and the Assistant from here.
// Boot order (OROS_BIBLE.md Part VI "Boot sequence"):
//   load → applyI18n → wire → registerSync → inheritPalette →
//   watchPalette → render → take a pending deep link.
// Data:
//   - synced slice "publish" (oros-publish-data), merge =
//     OrosPublishCore.merge (R5, R17, R26)
//   - device-local (R10): oros-publish-prefs { tab, sort, st }
//   - cover pictures: files on the orOS disk under
//     /internal/Publishing/Covers (re-drawn on a canvas: no EXIF)
// Sections:
//   1. Strings + helpers
//   2. Storage, prefs, sync slice
//   3. Shell services (dialogs, disk, clipboard)
//   4. Titles list
//   5. Title editor
//   6. Cover picture
//   7. Barcode dialog
//   8. ISBN register
//   9. Settings
//  10. Dialogs + toast
//  11. Keyboard (Contract Β) + deep link
//  12. Palette + boot
// ============================================================
(function () {
  "use strict";

  var SCRIPT_V = "";
  (function () {
    var m = (document.currentScript && document.currentScript.src || "").match(/[?&]v=([^&#]+)/);
    SCRIPT_V = m ? m[1] : "";
    console.log("publish/app.js v" + (SCRIPT_V || "?") + " boot");
  })();

  var APP_ID = "publish";
  var STORAGE_KEY = "oros-publish-data";
  var PREFS_KEY = "oros-publish-prefs";
  var C = window.OrosPublishCore;
  var CURRENCIES = ["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK", "RON", "BGN", "HUF", "TRY"];

  // ---------- 1. Strings + helpers ----------
  var STR = {
    en: {
      "app.name": "Publishing",
      "tab.titles": "Titles", "tab.isbn": "Codes",
      "btn.new": "New title", "btn.settings": "Settings", "btn.back": "Titles", "btn.close": "Close",
      "btn.cancel": "Cancel", "abdur.title": "Audiobook length from Studio", "abdur.set": "Set the length of the audiobook edition of “{t}” to {n} min?", "abdur.change": "Change the length of the audiobook edition of “{t}” from {old} to {n} min?", "abdur.yes": "Write the length", "abdur.done": "The audiobook lasts {n} min", "abdur.same": "The audiobook edition already says {n} min", "btn.save": "Save", "btn.add": "Add", "btn.del": "Delete", "btn.undo": "Undo",
      "btn.copy": "Copy", "btn.remove": "Remove",
      "q.ph": "Search titles, people, ISBN…", "q.label": "Search",
      "sort.rel": "Release date", "sort.t": "Title A–Z", "sort.m": "Last edited", "sort.label": "Sort",
      "f.all": "All",
      "st.idea": "Idea", "st.prod": "In production", "st.out": "Released", "st.oop": "Out of print",
      "empty.first": "Keep every book you publish in one place: its formats, ISBNs, prices, sizes, back-cover text and cover. Later you can send a title to your shop, to Stock, to Layout and to the Newsletter from here.",
      "empty.first.btn": "Add your first title",
      "empty.list": "No title matches.",
      "gaps": "Still missing: {list}", "gaps.none": "Everything for the release is filled in.",
      "gap.author": "author", "gap.fmt": "a format", "gap.isbn": "ISBN", "gap.price": "price", "gap.pages": "pages",
      "gap.blurb": "back-cover text", "gap.rel": "release date", "gap.cov": "cover",
      "gaps.n": "{n} missing",
      "ctr.sec": "Contracts", "ctr.none": "No contract in CRM for this title. Add it on the creator's card in CRM, with its end day.", "ctr.noCrm": "CRM keeps the contracts: open it once on this device.",
      "ctr.until": "until {d}", "ctr.soon": "ends {d} · in {n} days", "ctr.today": "ends today", "ctr.ended": "ended {d} · no decision yet", "ctr.term": "ended by agreement {d}", "ctr.noEnd": "no end day", "ctr.snz": "decision on {d}",
      "ctr.fmt.p": "Print", "ctr.fmt.e": "Digital", "ctr.fmt.x": "Contract", "ctr.rights": "Rights: {v}", "ctr.perp": "for ever under its CC licence", "ctr.rt.print": "print", "ctr.rt.ebook": "e-book", "ctr.rt.audio": "audio",
      "ctr.renew": "Renew", "ctr.post": "Put off", "ctr.mail": "Email", "ctr.end": "End", "ctr.more": "More…", "ctr.all": "All contracts in CRM",
      "ctr.sale": "{f}: the contract has ended, but this format is still linked to a shop product. Check whether it should still be sold.",
      "ctr.badge.soon": "Contract ends {d}", "ctr.badge.ended": "Contract ended", "ctr.badge.on": "Contract until {d}", "ctr.badge.term": "Contract ended by agreement",
      "new.title": "New title", "new.name": "Title", "new.author": "Author (optional)", "new.go": "Create", "new.plan": "Make the release plan from the release date",
      "sec.main": "The book", "sec.ppl": "People", "sec.fmts": "Formats", "sec.texts": "Texts", "sec.cover": "Cover",
      "f.t": "Title", "f.sub": "Subtitle", "f.ser": "Series", "f.sn": "No. in series", "f.st": "Status",
      "f.rel": "Release date", "f.run": "Print run (copies)", "f.lang": "Language",
      "fp.in": "Fixed book price until {d}: at most 10% off", "fp.free": "Free price since {d}", "fp.noMonth": "Month missing: counted from January.",
      "fp.exempt": "Outside the fixed book price", "fp.floor": "Lowest price to the public until {d}: {p}", "fp.mode": "Fixed book price",
      "fp.m.": "Counted from the release month", "fp.m.y": "Only the year is known (from January)", "fp.m.issn": "Outside: magazine (ISSN)", "fp.m.free": "Outside: free of charge",
      "fp.all": "Any price", "fp.c.in": "Inside the 18 months", "fp.c.free": "Free price", "fp.c.nm": "Month missing", "fp.b.in": "Fixed to {d}", "fp.b.nm": "Month missing",
      "f.blurb": "Back-cover text", "f.bio": "About the author", "f.kw": "Keywords (comma separated)", "f.notes": "Notes (only for you)",
      "role.a": "Author", "role.t": "Translator", "role.i": "Illustrator", "role.e": "Editor", "role.c": "Cover design",
      "role.n": "Narrator", "role.o": "Other",
      "ppl.add": "+ Person", "ppl.name": "Name", "ppl.role": "Role", "ppl.none": "No people yet.",
      "fmt.pb": "Paperback", "fmt.hb": "Hardback", "fmt.eb": "E-book", "fmt.ab": "Audiobook", "fmt.ot": "Other",
      "fmt.add": "+ Format", "fmt.none": "No formats yet. Add the paperback, the e-book and so on, each with its own ISBN.",
      "fmt.kind": "Format", "fmt.isbn": "ISBN", "fmt.price": "Price ({cur})", "fmt.pages": "Pages",
      "fmt.w": "Width (mm)", "fmt.h": "Height (mm)", "fmt.sp": "Spine (mm)", "fmt.sht": "Paper per sheet (mm)", "fmt.wt": "Weight (g)",
      "fmt.bind": "Binding", "fmt.paper": "Paper", "fmt.dur": "Length (minutes)", "fmt.note": "Note",
      "fmt.next": "Next free", "fmt.barcode": "Barcode", "fmt.cover": "Cover in Layout", "cov.noLayout": "Layout could not be opened from here.",
      "fmt.epub": "EPUB from Layout", "fmt.epubReady": "EPUB ready, {d}", "fmt.epubOpen": "Preview", "ep.marked": "EPUB marked ready", "ep.noFmt": "That e-book format is no longer here.", "fmt.del": "Remove format",
      "isbn.ok": "Valid ISBN · ISBN-10 {ten}", "isbn.ok13": "Valid ISBN (979, no ISBN-10)",
      "isbn.len": "An ISBN has 13 digits (or 10 for an old one).", "isbn.check": "The check digit does not match: a typo?",
      "isbn.prefix": "An ISBN-13 starts with 978 or 979.",
      "isbn.clash": "Also used by: {list}", "isbn.elsewhere": "marked as used elsewhere",
      "isbn.noBlock": "Add your ISBN block in the ISBN tab, then this button gives you the next free number.",
      "isbn.full": "Every number of your blocks is in use.",
      "isbn.pickBlock": "Which block?",
      "cov.add": "Add a cover picture", "cov.change": "Change", "cov.missing": "The picture is not on this device yet.",
      "cov.noDisk": "The orOS disk is not available here, so the cover cannot be kept.",
      "cov.bad": "This picture could not be read.", "cov.hint": "A JPEG or PNG of the front cover. orOS keeps a copy up to 1600 px for lists, the shop and the newsletter.",
      "del.title": "Delete “{t}”?", "del.body": "The title and its numbers leave the register. You can undo right after.",
      "del.done": "Deleted “{t}”",
      "bc.title": "Barcode · {fmt}", "bc.svg": "Download SVG", "bc.png": "Download PNG",
      "bc.hint": "EAN-13 for the back cover. The SVG prints at the standard size (about 37 × 29 mm); keep a white margin around it.",
      "isbn.blocks": "Your ISBN blocks", "isbn.addBlock": "Add a block",
      "isbn.blocksNone": "Your national ISBN agency gives a publisher a block of numbers, for example 978-618-5321 for 100 books. Add it here and orOS tells you the next free number and warns about numbers used twice.",
      "blk.prefix": "Prefix as the agency gave it", "blk.prefix.ph": "978-618-5321", "blk.note": "Note (optional)",
      "blk.bad": "Write the prefix with its hyphens, for example 978-618-5321 (9 to 11 digits, starting 978 or 979).",
      "blk.dup": "This block is already in the list.",
      "blk.used": "{used} of {size} in use · {free} free",
      "blk.next": "Next free:", "blk.full": "This block is full.",
      "blk.newWith": "New title with it",
      "blk.del": "Remove block", "blk.delAsk": "Remove the block {p}? The numbers on your titles stay as they are.",
      "blk.removed": "Block removed",
      "blk.show": "Numbers in use ({n})",
      "x.title": "Used outside this app", "x.hint": "A number given to a book before you used orOS, or spoiled: orOS will not offer it again.",
      "x.add": "Mark a number as used", "x.isbn": "ISBN", "x.note": "What it was used for",
      "x.none": "None.", "x.done": "Marked as used", "x.removed": "No longer marked",
      "clash.title": "Numbers used twice", "clash.one": "{isbn}: {list}",
      "chk.title": "Check a code", "chk.ph": "Paste or type any ISBN, ISRC, UPC or EAN",
      "chk.ok": "Valid. ISBN-13 {thirteen}{ten}", "chk.ten": " · ISBN-10 {ten}",
      "chk.uses": "In use: {list}", "chk.free": "Not used by any of your titles.",
      "kb.title": "Steps from Kanban", "kb.card": "Card: {b} › {c}", "kb.open": "Open in Kanban", "kb.unlink": "Unlink",
      "kb.unlinkHint": "The steps go back to the release plan, and this title is not linked again by its name.",
      "kb.link": "Link to a Kanban card…", "kb.noCard": "No board with Author Portal steps has cards yet.",
      "kb.pickT": "Link to a Kanban card", "kb.pickHint": "The card's steps become the steps of “{t}”. Cards with a name like the title's come first.",
      "kb.pickFind": "Find a card", "kb.pickNear": "similar name", "kb.pickTaken": "Linked to “{t}”", "kb.pickNone": "No card matches.",
      "kb.pickMore": "{n} more: type to narrow the list.", "kb.linked": "Linked to the card “{c}”.",
      "kb.gone": "The linked Kanban card is not on this device: open Kanban once, or the card was deleted.",
      "kb.hint": "Tick a step and the card moves on to the next step; untick it and the card goes back. Moving the card in Kanban ticks the steps here.",
      "kb.part": "Part {n}", "kb.cur": "now", "kb.askT": "Move the card?", "kb.ask": "The card moves to “{c}”, and these steps change with it: {s}.",
      "kb.go": "Move", "kb.moved": "The card moved to “{c}”.", "kb.fail": "Kanban could not save the move. Nothing was changed.",
      "kb.noModel": "Kanban is not loaded here yet. Try again in a moment.",
      "plan.tr": "Translations (Writer, as this device saw them)", "plan.trRow": "{from} → {to} · {p}% · {d} of {w} words", "plan.trDue": "deadline {d}", "plan.trOpen": "Open",
      "plan.title": "Release plan", "plan.none": "Set the release date, then make the plan: orOS dates every step back from it (manuscript, editing, proofs, cover, ISBN, printer, presentation).",
      "plan.make": "Make the plan", "plan.redate": "Re-date from the release date", "plan.redateHint": "Open steps get new dates from the release date; done steps keep theirs.",
      "plan.add": "+ Step", "plan.addName": "Name of the step", "plan.todo": "Send to To-Do", "plan.del": "Remove step",
      "plan.late": "late", "plan.lateN": "{n} late", "plan.next": "Next: {s} · {d}", "plan.allDone": "All steps done.",
      "plan.noneMus": "Set the release date, then make the plan: orOS dates every step back from it (master, artwork, metadata and codes, upload to the distributor, pitch, pre-save, first week).", "plan.noRel": "Set the release date first.", "plan.todoBy": "By {d} · {t}", "plan.todoNone": "No open steps to send.", "plan.date": "Date",
      "tab.roy": "Royalties",
      "sec.roy": "Royalties", "roy.none": "No royalty terms. Add who is paid for this book, how much and on what.",
      "roy.add": "+ Terms", "roy.who": "Paid to", "roy.pct": "Royalty (%)", "roy.base": "On", "roy.base.list": "List price", "roy.base.net": "What came in (net)",
      "roy.k": "Formats", "roy.k.all": "All formats", "roy.adv": "Advance ({cur})", "roy.del": "Remove these terms",
      "roy.hint": "Sales come from Stock: every sale recorded there (till, shop orders, invoices, consignment settlements) of a product whose SKU or barcode is the format's ISBN. Sales Stock never saw, such as e-books, are typed into the statement.",
      "roy.people": "Who is paid", "roy.peopleNone": "No royalty terms yet. Open a title and add them in its Royalties section.",
      "roy.titlesN": "{n} titles", "roy.newSt": "New statement…", "roy.stmts": "Statements", "roy.stmtsNone": "No statements yet.",
      "roy.period": "Period", "roy.p.half": "Last half-year", "roy.p.year": "Last year", "roy.p.quarter": "Last quarter", "roy.p.custom": "Other dates",
      "roy.from": "From", "roy.to": "To", "roy.units": "Units", "roy.unit": "Per unit ({cur})", "roy.earned": "Earned",
      "roy.advLeft": "Advance still to recoup: {a}", "roy.advRec": "Advance recouped this time: {a}",
      "roy.due": "Payable: {a}", "roy.issue": "Issue statement", "roy.issued": "Statement issued",
      "roy.warnClosed": "Stock closed its books inside this period: sales before that date are archived and not counted here. Type them in if needed.",
      "roy.warnMissing": "Not in Stock (no product with this ISBN): {list}. Type the units by hand.",
      "roy.empty": "Nothing to put on this statement: no title has terms for this person.",
      "roy.st": "Royalty statement", "roy.stFor": "{n} · {from} – {to}", "roy.paidOn": "Paid {d}", "roy.unpaid": "Not paid yet",
      "roy.void": "Voided", "roy.print": "Print or PDF", "roy.mail": "E-mail", "roy.budget": "Add to Budget",
      "roy.markPaid": "Mark paid", "roy.markUnpaid": "Mark not paid", "roy.voidIt": "Void", "roy.voidQ": "Void this statement? It stays in the list, crossed out, and no longer counts towards the advance.",
      "roy.mailSubj": "Royalty statement {from} – {to}", "roy.mailHi": "Hello {n},", "roy.mailBody": "Here is your royalty statement for {from} – {to}.",
      "roy.th.title": "Title", "roy.th.fmt": "Format", "roy.th.units": "Units", "roy.th.base": "Base", "roy.th.pct": "%", "roy.th.earned": "Earned",
      "roy.total": "Earned in the period", "roy.advance": "Advance",
      "dist.btn": "📥 Import sales report…", "dist.hint": "A music distributor's sales report becomes royalty statements: DistroKid (Bank › See Excel version) is read as it is, any other CSV, TSV or spreadsheet (.xlsx, .ods) after you choose its columns. Lines are matched by ISRC to tracks, then by UPC/EAN to releases. Tracks with master shares pay their owners, the others pay the release's royalty terms.", "dist.title": "Sales report",
      "dist.found": "{n} report", "dist.generic": "Choose which column is which.", "dist.cols": "Columns",
      "dist.f.month": "Month", "dist.f.isrc": "ISRC", "dist.f.upc": "UPC/EAN",
      "dist.f.qty": "Units or streams", "dist.f.amt": "Earnings", "dist.f.cur": "Currency column",
      "dist.f.title": "Title", "dist.f.artist": "Artist", "dist.f.store": "Store",
      "dist.cur": "Currency (when no column)", "dist.note": "Note on the statements", "dist.need": "Choose at least the month, the earnings, and the ISRC, UPC/EAN or title column.",
      "dist.needCur": "Type the report's currency (3 letters, such as USD).", "dist.noLines": "No usable lines in this file.", "dist.period": "{from} – {to} · {n} lines",
      "dist.bad": "{n} lines without a month, an amount or a code were left out.", "dist.sum": "{cur}: {a} matched · {b} not matched", "dist.unmatched": "Not matched",
      "dist.unHint": "These codes are on no track or edition. Link a line to a track (its ISRC is then kept on the track), or add the codes to the release and import again.", "dist.link": "Link to track…", "dist.sts": "Statements",
      "dist.noSt": "Nothing to pay: the matched tracks have no master shares, and their releases no royalty terms on all formats.", "dist.overlap": "There is already a statement for this person in these months.", "dist.noAdv": "Advances (in {cur}) are not recouped by a statement in another currency.",
      "dist.issue": "Issue ticked statements", "dist.done": "{n} statements issued", "dist.err.big": "The file is larger than 20 MB.",
      "dist.err.cols": "This file doesn't look like a table (CSV, TSV or spreadsheet).", "dist.err.empty": "The file has no lines.", "dist.err.rows": "The file has too many lines (over 200,000).",
      "dist.err.type": "The file could not be read.", "dist.err.read": "The file could not be read.", "dist.row": "Sales",
      "dist.qty": "{n} units",
      "tab.subs": "Submissions",
      "sub.add": "+ Submission", "sub.none": "No manuscripts yet. Add one here, or in Mail open the message and choose Other apps › Manuscript submission in Publishing.",
      "sub.n": "Name", "sub.email": "E-mail", "sub.t": "Working title", "sub.d": "Received", "sub.st": "Status", "sub.note": "Notes",
      "sub.st.new": "New", "sub.st.read": "Being read", "sub.st.short": "Shortlisted", "sub.st.yes": "Accepted", "sub.st.no": "Declined",
      "sub.all": "All", "sub.open": "Open",
      "sub.late": "{n} waiting more than {d} days without an answer", "sub.lateOne": "no answer for {d} days",
      "sub.ans": "Answered {d}", "sub.from": "From Mail: check and save.",
      "sub.ack": "Thank for it", "sub.no": "Decline", "sub.yes": "Accept",
      "sub.mkTitle": "Make it a title", "sub.titleMade": "Title created", "sub.openTitle": "Open the title",
      "sub.del": "Delete", "sub.deleted": "Submission deleted", "sub.noMail": "Without an e-mail address the answer goes to the clipboard.",
      "sub.subj.ack": "Your manuscript “{title}”", "sub.subj.no": "Your manuscript “{title}”", "sub.subj.yes": "Your manuscript “{title}”",
      "tpl.title": "Answers and contract", "tpl.hint": "Your own texts. {name}, {title}, {imprint}, {days} and, in the contract, {pct}, {base}, {adv}, {formats}, {date} are filled in. Empty = the built-in text.",
      "tpl.ack": "Thanks for a manuscript", "tpl.no": "Declining", "tpl.yes": "Accepting", "tpl.con": "Contract", "tpl.days": "Flag a submission after (days)",
      "tpl.ack.text": "Dear {name},\n\nThank you for sending us “{title}”. It has arrived and we will read it carefully. We usually answer within {days} days.\n\nWith best wishes,\n{imprint}",
      "tpl.no.text": "Dear {name},\n\nThank you for letting us read “{title}”. After careful reading we have decided not to publish it. This is not a judgement of its worth: we can take on only a few books each year. We wish you every success in finding it the right home.\n\nWith best wishes,\n{imprint}",
      "tpl.yes.text": "Dear {name},\n\nWe read “{title}” with great pleasure and would like to talk about publishing it. When would it suit you to meet or speak?\n\nWith best wishes,\n{imprint}",
      "tpl.con.text": "PUBLISHING AGREEMENT (draft)\n\nDate: {date}\n\nBetween {imprint} (the Publisher) and {name} (the Author).\n\n1. The work. The Author grants the Publisher the right to publish “{title}” in these formats: {formats}.\n2. Royalties. The Publisher pays the Author {pct}% of {base} on every copy sold, with a statement at least once a year.\n3. Advance. On signing, the Publisher pays an advance of {adv}, recouped from the royalties.\n4. Term and territory: ______\n5. Delivery and approval of the manuscript: ______\n6. Rights return to the Author if the work stays out of print for ______\n\nThis draft is a starting point, not legal advice: have it checked before signing.\n\nFor the Publisher ______________          The Author ______________",
      "con.btn": "Contract in Writer", "con.doc": "Contract · {t} · {n}", "con.base.list": "the list price", "con.base.net": "the net receipts",
      "kit.btn": "Release kit in Atelier", "pd.btn": "Is it public domain?", "kit.lineOn": "Out {d}", "kit.lineMus": "Out {d} · pre-save now", "kit.lineNow": "Out now",
      "tab.posts": "Posts", "post.add": "+ Post", "post.none": "Plan your posts once: text, picture and day. On the day Publishing shows them as due (and the Calendar lists them); you post them from each network's own page, the text already in it.",
      "post.due": "Due now", "post.next": "Coming up", "post.done": "Posted", "post.dueN": "{n} posts to make", "post.title": "Post",
      "post.d": "Day", "post.at": "Time (optional)", "post.ti": "About the title (optional)", "post.noTi": "(none)", "post.tx": "Text",
      "post.start": "Start from the title", "post.nets": "Where", "post.img": "Picture", "post.imgNone": "No picture", "post.imgCov": "The title's cover",
      "post.imgFile": "From Files…", "post.imgKeep": "The picture chosen before", "post.over": "{n} is over {net}'s {max} characters",
      "post.len": "{n} characters", "post.go": "Copy and open {net}", "post.goHome": "Copy and open {net} (paste the text there)",
      "post.noMast": "Set your Mastodon server in Settings to open it from here.", "post.copy": "Copy the text", "post.copyImg": "Copy the picture", "post.saveImg": "Save the picture",
      "post.imgCopied": "Picture copied", "post.imgFail": "The picture could not be copied: save it instead.",
      "post.mark": "Mark posted", "post.unmark": "Not posted yet", "post.del": "Delete", "post.deleted": "Post deleted", "post.need": "Write a text or choose a picture.",
      "post.needDay": "Pick a day.", "post.saved": "Post planned", "post.link": "Plan a post…", "post.mast": "Your Mastodon server (e.g. mastodon.social)",
      "net.mastodon": "Mastodon", "net.bluesky": "Bluesky", "net.x": "X", "net.threads": "Threads", "net.facebook": "Facebook", "net.linkedin": "LinkedIn", "net.instagram": "Instagram",
      "sec.rc": "Review copies and reviews", "rc.none": "Who got the book for review, and what they wrote. A reminder comes 3 weeks after a copy went out.",
      "rc.add": "+ Review copy", "rc.n": "Name", "rc.out": "Outlet (paper, blog, show)", "rc.email": "E-mail", "rc.d": "Sent",
      "rc.st": "Status", "rc.st.sent": "Sent", "rc.st.rev": "Reviewed", "rc.st.no": "No review",
      "rc.url": "Link to the review (https)", "rc.q": "Quote", "rc.rd": "Review date", "rc.fu": "Followed up {d}",
      "rc.late": "follow up", "rc.follow": "Follow up by e-mail", "rc.copyQ": "Copy the quotes",
      "rc.badUrl": "The link must start with https://", "rc.del": "Delete",
      "rc.fuSubj": "“{title}”", "rc.fuBody": "Dear {name},\n\nI hope “{title}” reached you safely. If you have had a chance to read it, we would love to hear what you thought, and to share your review if you write one.\n\nWith best wishes,\n{imprint}",
      "send.title": "Send to other apps", "send.hint": "Nothing is saved in the other app until you save it there. Your shop gets a draft that you publish yourself.",
      "send.fmt": "Format", "send.noFmt": "Add a format first.", "send.shop": "Draft in my shop", "send.stock": "Item in Stock",
      "send.news": "Block in Newsletter", "send.pr": "Press release in Writer", "send.noApp": "That app could not be opened from here.",
      "send.linked": "In the shop: product #{id}", "send.open": "Open in the shop",
      "shop.title": "Draft in the shop · {fmt}", "shop.acct": "Shop",
      "shop.none": "Connect your WooCommerce shop first, in Settings › Connected services. Your keys stay on your devices.",
      "shop.connect": "Connected services",
      "shop.what": "orOS creates a draft product with the name, SKU (the ISBN), price, back-cover text, weight and size. Add pictures, categories and stock in the shop, then publish it there.",
      "shop.go": "Create draft", "shop.busy": "Talking to the shop…", "shop.done": "Draft created: product #{id}.",
      "shop.exists": "The shop already has a product with this ISBN ({name}, #{id}). orOS linked it to this format and created nothing.",
      "shop.cur": "The shop sells in {shop} and your prices are in {mine}, so the draft has no price.",
      "shop.dup": "The shop refused it: the ISBN is already used as a SKU (maybe by a product in the trash).",
      "shop.err.offline": "You're offline.", "shop.err.auth": "The shop did not accept the keys. Check them in Settings › Connected services.",
      "shop.err.notfound": "The shop's REST API was not found at that address.", "shop.err.network": "The shop did not answer.",
      "shop.err.relay": "The shop doesn't answer this browser, and the orOS relay could not reach it either.",
      "shop.err.server": "The shop answered with an error.", "shop.err.busy": "The shop asks you to wait a little.",
      "shop.err.keys": "This device doesn't have the shop's keys.", "shop.err.denied": "orOS doesn't allow this call.",
      "shop.err.gone": "This shop was disconnected.", "shop.err.bad": "Something went wrong.",
      "fs.btn": "From the shop", "fs.title": "From the shop",
      "fs.what": "orOS reads your shop's books and shows what differs here: link, price, weight, size, and back-cover text or author where Publishing has none. Nothing changes until you tick it and press Take. Other publishers' books (another brand, or brought in by a book feed) and products without an ISBN stay out.",
      "fs.read": "Read the shop", "fs.reading": "Reading the shop… {n} products", "fs.brand": "Only the brand", "fs.allBrands": "Every brand",
      "fs.none": "Nothing to take: Publishing already agrees with the shop.", "fs.upd": "Changes to your titles", "fs.add": "Books in the shop that Publishing does not have",
      "fs.addHint": "Each becomes a new title (status idea) with one format, linked to the product.",
      "fs.skip": "Left out: {brand} of another brand, {feed} from a book feed, {isbn} without an ISBN.",
      "fs.k.wp": "Link to product #{now}", "fs.k.price": "Price", "fs.k.wt": "Weight (g)", "fs.k.w": "Width (mm)", "fs.k.h": "Height (mm)", "fs.k.sp": "Spine (mm)",
      "fs.k.blurb": "Back-cover text (empty here)", "fs.k.by": "Author (none here): {now}",
      "fs.go": "Take the ticked", "fs.done": "Taken: {n} changes, {a} new titles.", "fs.cur": "The shop sells in {shop}, Publishing in {mine}: prices are left out.",
      "shop.err.unknown": "The shop did not confirm it. The draft may already be there: look in your shop before you try again.",
      "news.btn": "See the book",
      "pr.head": "PRESS RELEASE", "pr.lead": "«{t}» by {a} is out.", "pr.leadNoA": "«{t}» is out.",
      "pr.leadImp": "{imp} presents «{t}» by {a}.", "pr.leadImpNoA": "{imp} presents «{t}».", "pr.rel": "Release date: {d}.",
      "pr.about": "About the author", "pr.details": "Details", "pr.pages": "{n} pages", "pr.contact": "Contact", "pr.docTitle": "Press release: {t}",
      "cost.tab": "Cost & result", "cost.sec": "Cost & result",
      "cost.intro": "What each book cost and what it brought in, read from your shop: Production Ledger (a Noxpress plugin) keeps the sales and the costs, Revenue Splitter the creators' shares. Amounts are net of VAT; shipping, consumables and payment fees are shared out over the books as the ledger does. Nothing is kept here: each reading shows the shop as it is now.",
      "cost.left": "Costs spread over a month's orders (shipping, consumables, payment fees) and general expenses are not any one book's, so they are not counted here.",
      "cost.none": "Connect your WooCommerce shop in Settings › Connected services first.", "cost.open": "Open Connected services",
      "cost.noShell": "Open Publishing from the orOS desktop to read the shop.",
      "cost.read": "Read from the shop", "cost.again": "Read again", "cost.reading": "Reading the shop…", "cost.readAt": "Read {when} from {shop}.",
      "cost.acct": "Shop", "cost.noFmt": "No format of this book is in the shop yet. Send a format to the shop (Send to other apps › Draft in my shop), or give the shop's product the same ISBN as SKU.",
      "cost.nothing": "The shop has no sales or costs for this book yet.",
      "cost.inc": "Income", "cost.costs": "Costs", "cost.shares": "Creators' shares", "cost.net": "Result",
      "cost.sales": "Shop sales · {n} copies", "cost.trade": "Bookshops (trade) · {n} copies", "cost.offsite": "Sold outside the shop",
      "cost.sharesHint": "As Revenue Splitter counts them, sales since {d}. Shares to the publisher (you) are shown but not taken off.",
      "cost.own": "you", "cost.span": "Records from {from} to {to}.",
      "cost.rsErr": "Revenue Splitter didn't answer, so creators' shares are not counted.",
      "cost.skuErr": "Some of the shop's products could not be looked up by ISBN; formats sent to the shop still count.",
      "cost.listNone": "No title has sales or costs in the shop yet. A title counts once one of its formats is in the shop (Draft in my shop, or the same ISBN as SKU).",
      "cost.col.t": "Title", "cost.col.n": "Copies", "cost.total": "Result",
      "cost.cat.printing": "Printing", "cost.cat.editing": "Editing and proofreading", "cost.cat.design": "Design and illustration",
      "cost.cat.sound": "Sound and mastering", "cost.cat.isbn": "ISBN and licences", "cost.cat.shipping": "Shipping",
      "cost.cat.consumables": "Consumables", "cost.cat.promotion": "Promotion", "cost.cat.events": "Events",
      "cost.cat.payment_fees": "Payment fees", "cost.cat.creators": "Creators", "cost.cat.general": "Other",
      "cost.inv": "invoice {n}",
      "cost.per": "Period", "cost.per.all": "Since the ledger's start", "cost.per.year": "This year", "cost.per.last": "Last year",
      "cost.how": "As Production Ledger counts it on the site, net of VAT: the book's own costs, plus its share of each month's shipping, consumables and payment fees (by the orders it was in), the creators' payouts from Revenue Splitter, and the shipping customers paid for it. General expenses are not any one book's: the tab adds them once, under all titles.",
      "cost.noRep": "This shop's Production Ledger is older than 1.1, so only the book's own costs and sales show. Update it on the site for the whole picture (shared costs, VAT, break-even).",
      "cost.repCur": "The shop's report is in another currency than Publishing's: only the book's own costs show.",
      "cost.since": "Since the ledger's start: {v}.", "cost.be": "{n} more copies to break even.",
      "cost.shipIn": "Shipping customers paid", "cost.shipOut": "Shipping (share of the courier's invoices)",
      "cost.cons": "Consumables (share)", "cost.fees": "Payment fees (share)", "cost.creators": "Creators' shares (Revenue Splitter)",
      "cost.roy": "Royalties to {n} ({pct}%, from this title's terms)", "cost.adv": "the advance, not yet earned",
      "cost.royHint": "Royalties from the title's terms: Revenue Splitter pays no one for this book and there is no «Creators» cost, so they are worked out here from the terms (Royalties section) and the copies sold.",
      "cost.noCosts": "No costs recorded for this book yet.", "cost.who": "Who gets a share",
      "cost.vat": "VAT", "cost.vatOut": "VAT on sales", "cost.vatIn": "VAT on costs", "cost.vatDue": "Difference (owed to the tax office)",
      "cost.vatHint": "VAT is not income or cost: it passes through to the tax office. The result above is without it.",
      "cost.view": "View", "cost.view.own": "Me personally", "cost.view.total": "Whole project",
      "cost.cofund": "Paid by co-producers", "cost.cofundOwn": "Of these costs, co-producers paid {v}: not counted as yours.",
      "cost.totalHint": "Whole project: every cost, the co-producers' part included; creators' shares stay inside the project, so they are not taken off.",
      "cost.hist": "With historical costs", "cost.histSec": "Historical costs (before the ledger's start)",
      "cost.histOld": "Historical costs need Production Ledger 1.4 or later on the shop.",
      "cost.histHint": "Historical costs are the ledger's entries marked «Historical»: what a book cost before the ledger began, whatever their date. With this on they count in the result, the result since the start and the copies still to sell; the ledger's own report on the site leaves them out.",
      "ana.sec": "Title analysis",
      "ana.none": "Title analysis needs Production Ledger 1.3 or later on the shop.",
      "ana.sold": "{n} copies sold, {v} net",
      "ana.free": "{n} free",
      "ana.stock": "{n} in stock",
      "ana.ch": "Sales channels",
      "ana.dl": "Delivery",
      "ana.events": "Events:",
      "ana.stores": "Consignments per bookstore",
      "ana.freeWhere": "Where the free copies went",
      "ana.freeHint": "From Revenue Splitter's copies register: outside the shares, taken off the stock.",
      "ana.dlHint": "Copies handed over in person count when the order has «Delivered by the publisher» and in every event sale. Old imported sales have no delivery data.",
      "ana.promo": "Promotion cost per material",
      "ana.noPromo": "No promotion cost entered for this title yet.",
      "ana.other": "Other promotion cost",
      "ana.col.ch": "Channel",
      "ana.col.dl": "Method",
      "ana.col.q": "Copies",
      "ana.col.net": "Net",
      "ana.col.vat": "VAT",
      "ana.col.item": "Material",
      "ana.col.store": "Bookstore",
      "ana.col.given": "Given",
      "ana.col.sold": "Sold",
      "ana.col.ret": "Returned",
      "ana.col.shelf": "On the shelf",
      "ana.col.owed": "Owed",
      "ana.col.year": "Year",
      "ana.col.unit": "Unit cost",
      "ana.ch.full": "e-shop, full price",
      "ana.ch.discount": "e-shop, discounted",
      "ana.ch.bundle": "e-shop, in a bundle",
      "ana.ch.free_order": "e-shop, free order",
      "ana.ch.import": "Old sales (import)",
      "ana.ch.event": "Fairs and festivals",
      "ana.ch.trade": "Bookstores, direct purchase",
      "ana.ch.consignment": "Bookstores, consignment (sold)",
      "ana.ch.author_buy": "Bought by the author",
      "ana.ch.free": "Free copies (register)",
      "ana.dl.allover": "Shipped with Allover",
      "ana.dl.boxnow": "Shipped with BOX NOW",
      "ana.dl.warehouse": "Pickup from the warehouse",
      "ana.dl.grafo": "Pickup from GrafoExMachina",
      "ana.dl.pickup_other": "Other pickup",
      "ana.dl.hand": "Hand to hand by the publisher",
      "ana.dl.none": "No delivery data",
      "ana.dl.other": "Other method",
      "ana.ft.promo": "Promotion / gift",
      "ana.ft.review": "Review / press",
      "ana.ft.legal": "Legal deposit",
      "ana.ft.author_free": "Author copies",
      "ana.day": "Date",
      "ana.apply": "Enter the promotion package ({v})",
      "ana.badDay": "Pick a date.",
      "ana.promoPrev": "{n} promotion entries, {v} in all, will be written on the shop.",
      "ana.promoNone": "The package was already entered for this title on that day: nothing to write.",
      "ana.promoDone": "{n} promotion entries written on the shop, {v} in all.",
      "ana.confirm": "Confirm",
      "ana.cancel": "Cancel",
      "ana.fail": "The shop refused it ({why}). Nothing was written.",
      "ana.sale": "Sale at an event",
      "ana.event": "Event",
      "ana.qty": "Copies",
      "ana.price": "Unit price incl. VAT",
      "ana.priceShop": "shop price",
      "ana.pay": "Payment",
      "ana.cash": "Cash",
      "ana.card": "Card",
      "ana.note": "Note",
      "ana.saleGo": "Check the sale",
      "ana.badSale": "Fill in the event, a date not in the future, 1–999 copies and a valid price.",
      "ana.salePrev": "A completed order «{e}» of {v} will be created on the shop.",
      "ana.saleDone": "Recorded as order #{n}, {v}.",
      "ana.saleHint": "It becomes a normal completed order with hand delivery: stock and Revenue Splitter's shares count as always. No e-mail is sent.",
      "ana.rates": "Promotion price list",
      "ana.mats": "Promotion cost per material and year",
      "ana.inPkg": "{n} per title",
      "ana.from": "from {d}",
      "ana.vatR": "VAT {r}%",
      "ana.pkg": "The promotion package costs {v} today ({n} net).",
      "ana.newPrice": "New price or new material",
      "ana.newItem": "New material…",
      "ana.key": "Key (a-z, 0-9, _)",
      "ana.label": "Name",
      "ana.from0": "Valid from",
      "ana.net": "Unit price (net)",
      "ana.vat": "VAT %",
      "ana.sup": "Supplier",
      "ana.inv": "Invoice",
      "ana.save": "Save price",
      "ana.badRate": "Check the material, the date and the amount (up to 4 decimals).",
      "ana.ratePrev": "{k}: {v} net from {d}, VAT {r}%. The old prices stay in the history.",
      "ana.rateDone": "Price saved on the shop.",
      "ana.rateHint": "A new price never erases the old one: it starts from a date, so the cost change shows year by year.",
      "cost.other": "Other products in the shop ({n})", "cost.general": "General expenses",
      "cost.err.nopl": "This shop doesn't answer as Production Ledger. Install it (1.0 or later) and turn on its orOS module.",
      "cost.err.cur": "The shop counts in {c}, Publishing in {cur}: nothing read. Change the currency in Publishing's settings.",
      "cost.err.big": "More than {n} records: reading stopped.",
      "cost.err.auth": "The shop refused the key. Check it in Settings › Connected services (a read key is enough).",
      "cost.err.keys": "This device doesn't have the shop's key yet. Enter it in Settings › Connected services.",
      "cost.err.offline": "You're offline.", "cost.err.busy": "The shop asks to slow down. Try again in a minute.",
      "cost.err.other": "Couldn't reach the shop. Try again later.",
      "set.own": "Other names you go by", "set.ownHint": "Comma separated. Revenue Splitter's shares to these names, and to the publisher name, are yours: they are not counted as a cost.",
      "set.title": "Settings", "set.cur": "Currency for prices", "set.imp": "Publisher name",
      "set.impHint": "Goes on covers and press texts.", "set.done": "Saved",
      "toast.copied": "Copied", "toast.saved": "Saved", "toast.exported": "Saved",
      "full": "This device is out of storage space. The change was not saved.",
      // wave M1: music releases
      "kind.book": "Books",
      "kind.mus": "Music",
      "new.type": "Type",
      "new.book": "Book",
      "new.mus": "Music: {k}",
      "new.artist": "Artist (optional)",
      "mt.single": "Single",
      "mt.ep": "EP",
      "mt.album": "Album",
      "mt.comp": "Compilation",
      "sec.mainMus": "The release",
      "sec.rel": "Release details",
      "f.mtk": "Type",
      "f.lbl": "Label",
      "f.gen": "Genre",
      "f.pl": "℗ line (who owns the recording)",
      "f.cl": "© line (who owns the artwork and texts)",
      "role.mus.a": "Artist",
      "sec.trk": "Tracks",
      "trk.none": "No tracks yet. Add one, or paste the whole track list at once.",
      "trk.add": "+ Tracks",
      "trk.addTitle": "Add tracks",
      "trk.lines": "Track titles",
      "trk.linesHint": "One track per line. A length at the end (3:45) is read too.",
      "trk.ph": "1. First song 3:45\n2. Second song 4:02",
      "trk.total": "{n} tracks · {time}",
      "trk.n": "{n} tracks",
      "trk.noIsrc": "no ISRC",
      "trk.t": "Title",
      "trk.ver": "Version (e.g. Radio edit)",
      "trk.art": "Artist, if not the release's",
      "trk.isrc": "ISRC",
      "trk.dur": "Length (m:ss)",
      "trk.durBad": "Write the length as m:ss, for example 3:45.",
      "trk.lang": "Language of the lyrics",
      "trk.ex": "Explicit lyrics",
      "trk.up": "Move up",
      "trk.down": "Move down",
      "trk.del": "Remove track",
      "trk.lyr": "Lyrics",
      "trk.music": "In Music",
      "trk.removed": "Track removed",
      "isrc.len": "An ISRC has 12 characters: CC-XXX-YY-NNNNN.",
      "isrc.shape": "Not an ISRC: 2 letters, then 3 letters or digits, then 7 digits.",
      "isrc.ok": "Valid ISRC.",
      "isrc.noPrefix": "Add your ISRC prefix in the Codes tab, or type the code your distributor gave you.",
      "isrc.full": "No free ISRC left this year in your prefixes.",
      "code.next": "Next free",
      "code.pick": "Which prefix?",
      "code.clash": "Already used: {list}",
      "sec.med": "Editions",
      "med.none": "No editions yet.",
      "med.add": "+ Edition",
      "med.kind": "Edition",
      "med.dig": "Digital",
      "med.cd": "CD",
      "med.vin": "Vinyl",
      "med.cas": "Cassette",
      "med.ot": "Other",
      "med.upc": "UPC / EAN",
      "med.cat": "Catalogue number",
      "med.dist": "Distributor",
      "med.del": "Remove edition",
      "med.removed": "Edition removed",
      "upc.len": "A UPC has 12 digits, an EAN 13.",
      "upc.check": "The check digit does not match: a typo?",
      "upc.isbn": "That is an ISBN (978 or 979), not a release code.",
      "upc.ok": "Valid {kind}.",
      "upc.noPrefix": "Add your GS1 prefix in the Codes tab, or type the code your distributor gave you.",
      "upc.full": "Your GS1 prefixes are full.",
      "gap.artist": "artist",
      "gap.trk": "tracks",
      "gap.isrc": "ISRC",
      "gap.dur": "track lengths",
      "gap.ed": "edition",
      "gap.upc": "UPC/EAN",
      "isrcp.title": "ISRC prefixes",
      "isrcp.add": "+ ISRC prefix",
      "isrcp.none": "If you have your own ISRC registrant code, add it here and each track gets the next free code. If your distributor gives the codes, you need nothing here.",
      "isrcp.prefix": "Prefix (country and registrant code)",
      "isrcp.bad": "Write 2 letters for the country and 3 letters or digits, for example GR-A1B.",
      "isrcp.used": "{n} codes in use",
      "isrcp.next": "Next free for {y}:",
      "upcp.title": "UPC / EAN prefixes (GS1)",
      "upcp.add": "+ GS1 prefix",
      "upcp.none": "If you have a GS1 company prefix, add it here and each edition gets the next free code with its check digit.",
      "upcp.prefix": "GS1 company prefix",
      "upcp.f": "Code type",
      "upcp.ean": "EAN-13 (13 digits)",
      "upcp.upc": "UPC-A (12 digits)",
      "upcp.bad": "A GS1 prefix has 6 to 11 digits (and is not 978 or 979).",
      "prefix.del": "Remove prefix",
      "prefix.delAsk": "Remove the prefix {p}? The codes of your tracks and editions stay as they are.",
      "codex.title": "Release codes used elsewhere",
      "codex.hint": "ISRCs, UPCs or EANs you used outside this app, or spoiled ones: they are never offered as free.",
      "codex.add": "+ Code",
      "codex.code": "ISRC or UPC / EAN",
      "codex.bad": "Not a valid ISRC, UPC or EAN.",
      "mclash.title": "Release codes used more than once",
      "chk.code": "Valid {kind} {c}",
      // wave M2: credits and splits
      "sec.cr": "Credits",
      "sec.sw": "Songwriting shares",
      "sec.sm": "Master ownership",
      "cr.art": "Artist",
      "cr.feat": "Featured artist",
      "cr.comp": "Composer",
      "cr.lyr": "Lyricist",
      "cr.arr": "Arranger",
      "cr.prod": "Producer",
      "cr.mix": "Mixing engineer",
      "cr.mast": "Mastering engineer",
      "cr.eng": "Recording engineer",
      "cr.mus": "Musician",
      "cr.o": "Other",
      "cr.ins": "Instrument or role",
      "cr.add": "+ Credit",
      "cr.none": "Who played, wrote, produced, mixed or mastered it.",
      "sw.soc": "Society",
      "sw.add": "+ Writer",
      "sw.none": "Who wrote the song and their share of it (with their collecting society and IPI, if they have one).",
      "sm.add": "+ Owner",
      "sm.none": "Who owns the recording and their share of it.",
      "sh.sumOk": "Adds up to {s}%.",
      "sh.sumBad": "Adds up to {s}%: the shares should make 100%.",
      "ss.btn": "Split sheet in Writer",
      "ss.head": "Split sheet: {t}",
      "ss.release": "Release: {t}",
      "ss.version": "Version: {v}",
      "ss.date": "Date: {d}",
      "ss.writers": "Songwriting shares (composition and lyrics)",
      "ss.masters": "Master ownership (the recording)",
      "ss.credits": "Credits",
      "ss.sum": "Note: the shares add up to {s}, not 100%.",
      "ss.agree": "By signing below, each person agrees to the shares above for this track.",
      "ss.sign": "Signature: ______________________    Date: ____________",
      "ss.doc": "Split sheet · {t}",
      "cr.all": "Same credits and splits on every track",
      "cr.allNone": "This release has only this track.",
      "cr.allAsk": "Copy the credits, songwriting shares and master ownership of “{t}” to the other {n} tracks? Theirs are replaced.",
      "cr.allGo": "Copy",
      "cr.allDone": "Copied to {n} tracks",
      "gap.splits": "shares that add up to 100%",
      "untitled": "Untitled", "by": "by {list}"
    },
    el: {
      "app.name": "Εκδόσεις",
      "tab.titles": "Τίτλοι", "tab.isbn": "Κωδικοί",
      "btn.new": "Νέος τίτλος", "btn.settings": "Ρυθμίσεις", "btn.back": "Τίτλοι", "btn.close": "Κλείσιμο",
      "btn.cancel": "Άκυρο", "abdur.title": "Διάρκεια ηχητικού βιβλίου από το Studio", "abdur.set": "Να γραφτεί διάρκεια {n} λεπ. στην έκδοση ηχητικού βιβλίου του «{t}»;", "abdur.change": "Να αλλάξει η διάρκεια της έκδοσης ηχητικού βιβλίου του «{t}» από {old} σε {n} λεπ.;", "abdur.yes": "Γράψε τη διάρκεια", "abdur.done": "Το ηχητικό βιβλίο διαρκεί {n} λεπ.", "abdur.same": "Η έκδοση ηχητικού βιβλίου γράφει ήδη {n} λεπ.", "btn.save": "Αποθήκευση", "btn.add": "Προσθήκη", "btn.del": "Διαγραφή", "btn.undo": "Αναίρεση",
      "btn.copy": "Αντιγραφή", "btn.remove": "Αφαίρεση",
      "q.ph": "Αναζήτηση τίτλων, προσώπων, ISBN…", "q.label": "Αναζήτηση",
      "sort.rel": "Ημερομηνία κυκλοφορίας", "sort.t": "Τίτλος Α–Ω", "sort.m": "Τελευταία αλλαγή", "sort.label": "Ταξινόμηση",
      "f.all": "Όλοι",
      "st.idea": "Ιδέα", "st.prod": "Σε παραγωγή", "st.out": "Κυκλοφορεί", "st.oop": "Εξαντλημένο",
      "empty.first": "Κράτα κάθε βιβλίο που εκδίδεις σε ένα σημείο: μορφές, ISBN, τιμές, διαστάσεις, κείμενο οπισθόφυλλου και εξώφυλλο. Αργότερα θα στέλνεις από εδώ έναν τίτλο στο κατάστημα, στο Απόθεμα, στη Σελιδοποίηση και στο Newsletter.",
      "empty.first.btn": "Πρόσθεσε τον πρώτο τίτλο",
      "empty.list": "Κανένας τίτλος δεν ταιριάζει.",
      "gaps": "Λείπουν ακόμα: {list}", "gaps.none": "Όλα για την κυκλοφορία είναι συμπληρωμένα.",
      "gap.author": "συγγραφέας", "gap.fmt": "μορφή", "gap.isbn": "ISBN", "gap.price": "τιμή", "gap.pages": "σελίδες",
      "gap.blurb": "κείμενο οπισθόφυλλου", "gap.rel": "ημερομηνία κυκλοφορίας", "gap.cov": "εξώφυλλο",
      "gaps.n": "λείπουν {n}",
      "ctr.sec": "Συμφωνητικά", "ctr.none": "Κανένα συμφωνητικό στο CRM για αυτόν τον τίτλο. Πρόσθεσέ το στην καρτέλα του δημιουργού στο CRM, με τη λήξη του.", "ctr.noCrm": "Τα συμφωνητικά τα κρατά το CRM: άνοιξέ το μία φορά σε αυτή τη συσκευή.",
      "ctr.until": "έως {d}", "ctr.soon": "λήγει {d} · σε {n} ημέρες", "ctr.today": "λήγει σήμερα", "ctr.ended": "έληξε {d} · χωρίς απόφαση", "ctr.term": "λύθηκε {d}", "ctr.noEnd": "χωρίς λήξη", "ctr.snz": "απόφαση στις {d}",
      "ctr.fmt.p": "Έντυπο", "ctr.fmt.e": "Ψηφιακό", "ctr.fmt.x": "Συμφωνητικό", "ctr.rights": "Δικαιώματα: {v}", "ctr.perp": "αέναο με την άδεια CC", "ctr.rt.print": "έντυπο", "ctr.rt.ebook": "ebook", "ctr.rt.audio": "ηχητικό",
      "ctr.renew": "Ανανέωση", "ctr.post": "Αναβολή", "ctr.mail": "Email", "ctr.end": "Λύση", "ctr.more": "Περισσότερα…", "ctr.all": "Όλα τα συμφωνητικά στο CRM",
      "ctr.sale": "{f}: το συμφωνητικό έχει λήξει, αλλά αυτή η μορφή είναι ακόμη συνδεδεμένη με προϊόν του καταστήματος. Έλεγξε αν πρέπει να συνεχίσει να πωλείται.",
      "ctr.badge.soon": "Λήξη συμφωνητικού {d}", "ctr.badge.ended": "Έληξε συμφωνητικό", "ctr.badge.on": "Συμφωνητικό έως {d}", "ctr.badge.term": "Συμφωνητικό λύθηκε",
      "new.title": "Νέος τίτλος", "new.name": "Τίτλος", "new.author": "Συγγραφέας (προαιρετικό)", "new.go": "Δημιουργία", "new.plan": "Φτιάξε την πορεία έκδοσης από την ημερομηνία κυκλοφορίας",
      "sec.main": "Το βιβλίο", "sec.ppl": "Πρόσωπα", "sec.fmts": "Μορφές", "sec.texts": "Κείμενα", "sec.cover": "Εξώφυλλο",
      "f.t": "Τίτλος", "f.sub": "Υπότιτλος", "f.ser": "Σειρά", "f.sn": "Αρ. στη σειρά", "f.st": "Κατάσταση",
      "f.rel": "Ημερομηνία κυκλοφορίας", "f.run": "Τιράζ (αντίτυπα)", "f.lang": "Γλώσσα",
      "fp.in": "Ενιαία τιμή έως {d}: έως 10% έκπτωση", "fp.free": "Ελεύθερη τιμή από {d}", "fp.noMonth": "Λείπει ο μήνας: μετρά από τον Ιανουάριο.",
      "fp.exempt": "Εκτός ενιαίας τιμής", "fp.floor": "Κατώτατη τιμή στο κοινό έως {d}: {p}", "fp.mode": "Ενιαία τιμή βιβλίου",
      "fp.m.": "Από τον μήνα κυκλοφορίας", "fp.m.y": "Μόνο το έτος είναι γνωστό (από Ιανουάριο)", "fp.m.issn": "Εκτός: περιοδικό (ISSN)", "fp.m.free": "Εκτός: δωρεάν",
      "fp.all": "Κάθε τιμή", "fp.c.in": "Μέσα στο 18μηνο", "fp.c.free": "Ελεύθερη τιμή", "fp.c.nm": "Λείπει ο μήνας", "fp.b.in": "Ενιαία έως {d}", "fp.b.nm": "Λείπει ο μήνας",
      "f.blurb": "Κείμενο οπισθόφυλλου", "f.bio": "Για τον συγγραφέα", "f.kw": "Λέξεις-κλειδιά (με κόμμα)", "f.notes": "Σημειώσεις (μόνο για σένα)",
      "role.a": "Συγγραφέας", "role.t": "Μεταφραστής", "role.i": "Εικονογράφος", "role.e": "Επιμελητής", "role.c": "Σχεδιασμός εξωφύλλου",
      "role.n": "Αφηγητής", "role.o": "Άλλο",
      "ppl.add": "+ Πρόσωπο", "ppl.name": "Όνομα", "ppl.role": "Ρόλος", "ppl.none": "Κανένα πρόσωπο ακόμα.",
      "fmt.pb": "Χαρτόδετο", "fmt.hb": "Σκληρόδετο", "fmt.eb": "E-book", "fmt.ab": "Ηχητικό βιβλίο", "fmt.ot": "Άλλο",
      "fmt.add": "+ Μορφή", "fmt.none": "Καμία μορφή ακόμα. Πρόσθεσε το χαρτόδετο, το e-book κ.λπ., το καθένα με το δικό του ISBN.",
      "fmt.kind": "Μορφή", "fmt.isbn": "ISBN", "fmt.price": "Τιμή ({cur})", "fmt.pages": "Σελίδες",
      "fmt.w": "Πλάτος (mm)", "fmt.h": "Ύψος (mm)", "fmt.sp": "Ράχη (mm)", "fmt.sht": "Χαρτί ανά φύλλο (mm)", "fmt.wt": "Βάρος (g)",
      "fmt.bind": "Βιβλιοδεσία", "fmt.paper": "Χαρτί", "fmt.dur": "Διάρκεια (λεπτά)", "fmt.note": "Σημείωση",
      "fmt.next": "Επόμενο ελεύθερο", "fmt.barcode": "Barcode", "fmt.cover": "Εξώφυλλο στο Layout", "cov.noLayout": "Το Layout δεν άνοιξε από εδώ.",
      "fmt.epub": "EPUB από το Layout", "fmt.epubReady": "EPUB έτοιμο, {d}", "fmt.epubOpen": "Προεπισκόπηση", "ep.marked": "Το EPUB σημειώθηκε έτοιμο", "ep.noFmt": "Αυτή η μορφή e-book δεν υπάρχει πια.", "fmt.del": "Αφαίρεση μορφής",
      "isbn.ok": "Σωστό ISBN · ISBN-10 {ten}", "isbn.ok13": "Σωστό ISBN (979, χωρίς ISBN-10)",
      "isbn.len": "Το ISBN έχει 13 ψηφία (ή 10 για παλιό).", "isbn.check": "Το ψηφίο ελέγχου δεν ταιριάζει: μήπως τυπογραφικό λάθος;",
      "isbn.prefix": "Το ISBN-13 αρχίζει από 978 ή 979.",
      "isbn.clash": "Το έχει και: {list}", "isbn.elsewhere": "σημειωμένο ως χρησιμοποιημένο αλλού",
      "isbn.noBlock": "Πρόσθεσε το μπλοκ ISBN σου στην καρτέλα ISBN και αυτό το κουμπί θα σου δίνει το επόμενο ελεύθερο.",
      "isbn.full": "Όλοι οι αριθμοί των μπλοκ σου χρησιμοποιούνται.",
      "isbn.pickBlock": "Από ποιο μπλοκ;",
      "cov.add": "Πρόσθεσε εικόνα εξωφύλλου", "cov.change": "Αλλαγή", "cov.missing": "Η εικόνα δεν έχει έρθει ακόμα σε αυτή τη συσκευή.",
      "cov.noDisk": "Ο δίσκος του orOS δεν είναι διαθέσιμος εδώ, οπότε το εξώφυλλο δεν μπορεί να κρατηθεί.",
      "cov.bad": "Αυτή η εικόνα δεν διαβάστηκε.", "cov.hint": "Ένα JPEG ή PNG του εμπρόσθιου εξωφύλλου. Το orOS κρατά αντίγραφο έως 1600 px για λίστες, κατάστημα και newsletter.",
      "del.title": "Διαγραφή του «{t}»;", "del.body": "Ο τίτλος και οι αριθμοί του φεύγουν από το μητρώο. Μπορείς να το αναιρέσεις αμέσως μετά.",
      "del.done": "Διαγράφηκε το «{t}»",
      "bc.title": "Barcode · {fmt}", "bc.svg": "Λήψη SVG", "bc.png": "Λήψη PNG",
      "bc.hint": "EAN-13 για το οπισθόφυλλο. Το SVG τυπώνεται στο κανονικό μέγεθος (περίπου 37 × 29 mm)· άφησε λευκό περιθώριο γύρω του.",
      "isbn.blocks": "Τα μπλοκ ISBN σου", "isbn.addBlock": "Προσθήκη μπλοκ",
      "isbn.blocksNone": "Ο εθνικός φορέας ISBN δίνει στον εκδότη ένα μπλοκ αριθμών, για παράδειγμα 978-618-5321 για 100 βιβλία. Πρόσθεσέ το εδώ και το orOS σού λέει το επόμενο ελεύθερο και σε προειδοποιεί για αριθμούς που μπήκαν δύο φορές.",
      "blk.prefix": "Πρόθεμα όπως το έδωσε ο φορέας", "blk.prefix.ph": "978-618-5321", "blk.note": "Σημείωση (προαιρετικό)",
      "blk.bad": "Γράψε το πρόθεμα με τις παύλες του, π.χ. 978-618-5321 (9 έως 11 ψηφία, αρχίζει από 978 ή 979).",
      "blk.dup": "Αυτό το μπλοκ υπάρχει ήδη στη λίστα.",
      "blk.used": "{used} από {size} σε χρήση · {free} ελεύθερα",
      "blk.next": "Επόμενο ελεύθερο:", "blk.full": "Το μπλοκ γέμισε.",
      "blk.newWith": "Νέος τίτλος με αυτό",
      "blk.del": "Αφαίρεση μπλοκ", "blk.delAsk": "Αφαίρεση του μπλοκ {p}; Οι αριθμοί στους τίτλους σου μένουν όπως είναι.",
      "blk.removed": "Το μπλοκ αφαιρέθηκε",
      "blk.show": "Αριθμοί σε χρήση ({n})",
      "x.title": "Χρησιμοποιημένα εκτός εφαρμογής", "x.hint": "Αριθμός που δόθηκε σε βιβλίο πριν από το orOS, ή χάλασε: το orOS δεν θα τον ξαναπροτείνει.",
      "x.add": "Σημείωσε αριθμό ως χρησιμοποιημένο", "x.isbn": "ISBN", "x.note": "Πού χρησιμοποιήθηκε",
      "x.none": "Κανένας.", "x.done": "Σημειώθηκε ως χρησιμοποιημένο", "x.removed": "Δεν είναι πια σημειωμένο",
      "clash.title": "Αριθμοί που μπήκαν δύο φορές", "clash.one": "{isbn}: {list}",
      "chk.title": "Έλεγχος κωδικού", "chk.ph": "Επικόλλησε ή γράψε οποιοδήποτε ISBN, ISRC, UPC ή EAN",
      "chk.ok": "Σωστό. ISBN-13 {thirteen}{ten}", "chk.ten": " · ISBN-10 {ten}",
      "chk.uses": "Σε χρήση: {list}", "chk.free": "Δεν το έχει κανένας από τους τίτλους σου.",
      "kb.title": "Βήματα από το Kanban", "kb.card": "Κάρτα: {b} › {c}", "kb.open": "Άνοιγμα στο Kanban", "kb.unlink": "Αποσύνδεση",
      "kb.unlinkHint": "Τα βήματα γυρίζουν στο πλάνο κυκλοφορίας και ο τίτλος δεν ξανασυνδέεται μόνος του με το όνομά του.",
      "kb.link": "Σύνδεση με κάρτα του Kanban…", "kb.noCard": "Κανένας πίνακας με βήματα του Author Portal δεν έχει ακόμη κάρτες.",
      "kb.pickT": "Σύνδεση με κάρτα του Kanban", "kb.pickHint": "Τα βήματα της κάρτας γίνονται βήματα του «{t}». Πρώτα έρχονται οι κάρτες με όνομα σαν του τίτλου.",
      "kb.pickFind": "Αναζήτηση κάρτας", "kb.pickNear": "παρόμοιο όνομα", "kb.pickTaken": "Συνδεδεμένη με το «{t}»", "kb.pickNone": "Καμία κάρτα δεν ταιριάζει.",
      "kb.pickMore": "Άλλες {n}: γράψε για να στενέψει η λίστα.", "kb.linked": "Συνδέθηκε με την κάρτα «{c}».",
      "kb.gone": "Η συνδεδεμένη κάρτα του Kanban δεν υπάρχει σε αυτή τη συσκευή: άνοιξε μία φορά το Kanban, ή η κάρτα διαγράφηκε.",
      "kb.hint": "Τίκαρε ένα βήμα και η κάρτα περνά στο επόμενο· ξετίκαρέ το και η κάρτα γυρίζει πίσω. Όταν μετακινείς την κάρτα στο Kanban, τα βήματα τικάρονται εδώ.",
      "kb.part": "Μέρος {n}", "kb.cur": "τώρα", "kb.askT": "Να μετακινηθεί η κάρτα;", "kb.ask": "Η κάρτα θα πάει στη στήλη «{c}» και αλλάζουν μαζί της αυτά τα βήματα: {s}.",
      "kb.go": "Μετακίνηση", "kb.moved": "Η κάρτα πήγε στη στήλη «{c}».", "kb.fail": "Το Kanban δεν μπόρεσε να αποθηκεύσει τη μετακίνηση. Δεν άλλαξε τίποτα.",
      "kb.noModel": "Το Kanban δεν έχει φορτώσει ακόμη εδώ. Δοκίμασε ξανά σε λίγο.",
      "plan.tr": "Μεταφράσεις (Writer, όπως τις είδε αυτή η συσκευή)", "plan.trRow": "{from} → {to} · {p}% · {d} από {w} λέξεις", "plan.trDue": "προθεσμία {d}", "plan.trOpen": "Άνοιγμα",
      "plan.title": "Πορεία έκδοσης", "plan.none": "Βάλε ημερομηνία κυκλοφορίας και φτιάξε την πορεία: το orOS βάζει ημερομηνίες σε κάθε βήμα μετρώντας ανάποδα (χειρόγραφο, επιμέλεια, διορθώσεις, εξώφυλλο, ISBN, τυπογραφείο, παρουσίαση).",
      "plan.make": "Φτιάξε την πορεία", "plan.redate": "Νέες ημερομηνίες από την κυκλοφορία", "plan.redateHint": "Τα ανοιχτά βήματα παίρνουν νέες ημερομηνίες από την κυκλοφορία· όσα έγιναν κρατούν τις δικές τους.",
      "plan.add": "+ Βήμα", "plan.addName": "Όνομα βήματος", "plan.todo": "Στείλε στο To-Do", "plan.del": "Αφαίρεση βήματος",
      "plan.late": "καθυστερεί", "plan.lateN": "{n} καθυστερούν", "plan.next": "Επόμενο: {s} · {d}", "plan.allDone": "Έγιναν όλα τα βήματα.",
      "plan.noneMus": "Βάλε ημερομηνία κυκλοφορίας και φτιάξε την πορεία: το orOS βάζει ημερομηνίες σε κάθε βήμα μετρώντας ανάποδα (master, artwork, στοιχεία και κωδικοί, ανέβασμα στον διανομέα, pitch, pre-save, πρώτη εβδομάδα).", "plan.noRel": "Βάλε πρώτα ημερομηνία κυκλοφορίας.", "plan.todoBy": "Έως {d} · {t}", "plan.todoNone": "Δεν υπάρχουν ανοιχτά βήματα.", "plan.date": "Ημερομηνία",
      "tab.roy": "Δικαιώματα",
      "sec.roy": "Δικαιώματα", "roy.none": "Δεν υπάρχουν όροι δικαιωμάτων. Πρόσθεσε ποιος πληρώνεται για αυτό το βιβλίο, πόσο και επί ποιου.",
      "roy.add": "+ Όροι", "roy.who": "Δικαιούχος", "roy.pct": "Ποσοστό (%)", "roy.base": "Επί", "roy.base.list": "Τιμής καταλόγου", "roy.base.net": "Εισπράξεων (καθαρά)",
      "roy.k": "Μορφές", "roy.k.all": "Όλες οι μορφές", "roy.adv": "Προκαταβολή ({cur})", "roy.del": "Αφαίρεση αυτών των όρων",
      "roy.hint": "Οι πωλήσεις έρχονται από το Απόθεμα: κάθε πώληση που καταγράφηκε εκεί (ταμείο, παραγγελίες καταστήματος, τιμολόγια, εκκαθαρίσεις παρακαταθηκών) προϊόντος που έχει ως κωδικό ή barcode το ISBN της μορφής. Πωλήσεις που δεν πέρασαν από το Απόθεμα, όπως τα e-book, τις γράφεις στην εκκαθάριση.",
      "roy.people": "Δικαιούχοι", "roy.peopleNone": "Δεν υπάρχουν ακόμα όροι δικαιωμάτων. Άνοιξε έναν τίτλο και πρόσθεσέ τους στην ενότητα Δικαιώματα.",
      "roy.titlesN": "{n} τίτλοι", "roy.newSt": "Νέα εκκαθάριση…", "roy.stmts": "Εκκαθαρίσεις", "roy.stmtsNone": "Καμία εκκαθάριση ακόμα.",
      "roy.period": "Περίοδος", "roy.p.half": "Τελευταίο εξάμηνο", "roy.p.year": "Πέρσι", "roy.p.quarter": "Τελευταίο τρίμηνο", "roy.p.custom": "Άλλες ημερομηνίες",
      "roy.from": "Από", "roy.to": "Έως", "roy.units": "Τεμάχια", "roy.unit": "Ανά τεμάχιο ({cur})", "roy.earned": "Δικαιώματα",
      "roy.advLeft": "Προκαταβολή που μένει να συμψηφιστεί: {a}", "roy.advRec": "Συμψηφίστηκε με την προκαταβολή: {a}",
      "roy.due": "Πληρωτέο: {a}", "roy.issue": "Έκδοση εκκαθάρισης", "roy.issued": "Η εκκαθάριση εκδόθηκε",
      "roy.warnClosed": "Το Απόθεμα έκλεισε βιβλία μέσα σε αυτή την περίοδο: οι πωλήσεις πριν από εκείνη την ημέρα έχουν αρχειοθετηθεί και δεν μετρούν εδώ. Γράψ' τες με το χέρι αν χρειάζεται.",
      "roy.warnMissing": "Δεν υπάρχουν στο Απόθεμα (κανένα προϊόν με αυτό το ISBN): {list}. Γράψε τα τεμάχια με το χέρι.",
      "roy.empty": "Δεν υπάρχει τίποτα για αυτή την εκκαθάριση: κανένας τίτλος δεν έχει όρους για αυτό το πρόσωπο.",
      "roy.st": "Εκκαθάριση δικαιωμάτων", "roy.stFor": "{n} · {from} – {to}", "roy.paidOn": "Πληρώθηκε {d}", "roy.unpaid": "Απλήρωτη",
      "roy.void": "Ακυρωμένη", "roy.print": "Εκτύπωση ή PDF", "roy.mail": "E-mail", "roy.budget": "Στον Προϋπολογισμό",
      "roy.markPaid": "Σήμανση ως πληρωμένη", "roy.markUnpaid": "Σήμανση ως απλήρωτη", "roy.voidIt": "Ακύρωση", "roy.voidQ": "Να ακυρωθεί αυτή η εκκαθάριση; Μένει στη λίστα διαγραμμένη και δεν μετρά πια στην προκαταβολή.",
      "roy.mailSubj": "Εκκαθάριση δικαιωμάτων {from} – {to}", "roy.mailHi": "Καλησπέρα {n},", "roy.mailBody": "Σου στέλνω την εκκαθάριση δικαιωμάτων για {from} – {to}.",
      "roy.th.title": "Τίτλος", "roy.th.fmt": "Μορφή", "roy.th.units": "Τεμάχια", "roy.th.base": "Βάση", "roy.th.pct": "%", "roy.th.earned": "Δικαιώματα",
      "roy.total": "Δικαιώματα περιόδου", "roy.advance": "Προκαταβολή",
      "dist.btn": "📥 Εισαγωγή αναφοράς πωλήσεων…", "dist.hint": "Η αναφορά πωλήσεων του διανομέα μουσικής γίνεται εκκαθαρίσεις δικαιωμάτων: του DistroKid (Bank › See Excel version) διαβάζεται όπως είναι, κάθε άλλο αρχείο CSV, TSV ή λογιστικό φύλλο (.xlsx, .ods) αφού διαλέξεις τις στήλες του. Οι γραμμές αντιστοιχίζονται με το ISRC στα κομμάτια και μετά με το UPC/EAN στις κυκλοφορίες. Τα κομμάτια με ποσοστά ηχογράφησης πληρώνουν τους δικαιούχους τους, τα υπόλοιπα τους όρους δικαιωμάτων της κυκλοφορίας.", "dist.title": "Αναφορά πωλήσεων",
      "dist.found": "Αναφορά {n}", "dist.generic": "Διάλεξε ποια στήλη είναι ποια.", "dist.cols": "Στήλες",
      "dist.f.month": "Μήνας", "dist.f.isrc": "ISRC", "dist.f.upc": "UPC/EAN",
      "dist.f.qty": "Τεμάχια ή ακροάσεις", "dist.f.amt": "Έσοδα", "dist.f.cur": "Στήλη νομίσματος",
      "dist.f.title": "Τίτλος", "dist.f.artist": "Καλλιτέχνης", "dist.f.store": "Κατάστημα",
      "dist.cur": "Νόμισμα (όταν δεν υπάρχει στήλη)", "dist.note": "Σημείωση στις εκκαθαρίσεις", "dist.need": "Διάλεξε τουλάχιστον τον μήνα, τα έσοδα και τη στήλη ISRC, UPC/EAN ή τίτλου.",
      "dist.needCur": "Γράψε το νόμισμα της αναφοράς (3 γράμματα, π.χ. USD).", "dist.noLines": "Δεν υπάρχουν χρήσιμες γραμμές σε αυτό το αρχείο.", "dist.period": "{from} – {to} · {n} γραμμές",
      "dist.bad": "Παραλείφθηκαν {n} γραμμές χωρίς μήνα, ποσό ή κωδικό.", "dist.sum": "{cur}: {a} αντιστοιχίστηκαν · {b} χωρίς αντιστοίχιση", "dist.unmatched": "Χωρίς αντιστοίχιση",
      "dist.unHint": "Αυτοί οι κωδικοί δεν υπάρχουν σε κανένα κομμάτι ή έκδοση. Σύνδεσε μια γραμμή με ένα κομμάτι (το ISRC της κρατιέται τότε στο κομμάτι) ή πρόσθεσε τους κωδικούς στην κυκλοφορία και κάνε ξανά εισαγωγή.", "dist.link": "Σύνδεση με κομμάτι…", "dist.sts": "Εκκαθαρίσεις",
      "dist.noSt": "Δεν υπάρχει κάτι πληρωτέο: τα κομμάτια που βρέθηκαν δεν έχουν ποσοστά ηχογράφησης και οι κυκλοφορίες τους όρους δικαιωμάτων για όλες τις μορφές.", "dist.overlap": "Υπάρχει ήδη εκκαθάριση για αυτό το πρόσωπο σε αυτούς τους μήνες.", "dist.noAdv": "Οι προκαταβολές (σε {cur}) δεν συμψηφίζονται με εκκαθάριση σε άλλο νόμισμα.",
      "dist.issue": "Έκδοση των επιλεγμένων", "dist.done": "Εκδόθηκαν {n} εκκαθαρίσεις", "dist.err.big": "Το αρχείο είναι μεγαλύτερο από 20 MB.",
      "dist.err.cols": "Αυτό το αρχείο δεν μοιάζει με πίνακα (CSV, TSV ή λογιστικό φύλλο).", "dist.err.empty": "Το αρχείο δεν έχει γραμμές.", "dist.err.rows": "Το αρχείο έχει πάρα πολλές γραμμές (πάνω από 200.000).",
      "dist.err.type": "Το αρχείο δεν διαβάστηκε.", "dist.err.read": "Το αρχείο δεν διαβάστηκε.", "dist.row": "Πωλήσεις",
      "dist.qty": "{n} τεμάχια",
      "tab.subs": "Υποβολές",
      "sub.add": "+ Υποβολή", "sub.none": "Κανένα χειρόγραφο ακόμα. Πρόσθεσε ένα εδώ, ή στο Mail άνοιξε το μήνυμα και διάλεξε Άλλες εφαρμογές › Υποβολή χειρογράφου στις Εκδόσεις.",
      "sub.n": "Όνομα", "sub.email": "E-mail", "sub.t": "Τίτλος εργασίας", "sub.d": "Παραλαβή", "sub.st": "Κατάσταση", "sub.note": "Σημειώσεις",
      "sub.st.new": "Νέα", "sub.st.read": "Σε ανάγνωση", "sub.st.short": "Στη μικρή λίστα", "sub.st.yes": "Εγκρίθηκε", "sub.st.no": "Απορρίφθηκε",
      "sub.all": "Όλες", "sub.open": "Ανοιχτές",
      "sub.late": "{n} περιμένουν πάνω από {d} ημέρες χωρίς απάντηση", "sub.lateOne": "χωρίς απάντηση {d} ημέρες",
      "sub.ans": "Απαντήθηκε {d}", "sub.from": "Από το Mail: έλεγξε και αποθήκευσε.",
      "sub.ack": "Ευχαριστήριο", "sub.no": "Απόρριψη", "sub.yes": "Έγκριση",
      "sub.mkTitle": "Κάν' το τίτλο", "sub.titleMade": "Ο τίτλος δημιουργήθηκε", "sub.openTitle": "Άνοιγμα τίτλου",
      "sub.del": "Διαγραφή", "sub.deleted": "Η υποβολή διαγράφηκε", "sub.noMail": "Χωρίς διεύθυνση e-mail η απάντηση αντιγράφεται στο πρόχειρο.",
      "sub.subj.ack": "Το χειρόγραφό σας «{title}»", "sub.subj.no": "Το χειρόγραφό σας «{title}»", "sub.subj.yes": "Το χειρόγραφό σας «{title}»",
      "tpl.title": "Απαντήσεις και συμβόλαιο", "tpl.hint": "Τα δικά σου κείμενα. Συμπληρώνονται τα {name}, {title}, {imprint}, {days} και, στο συμβόλαιο, τα {pct}, {base}, {adv}, {formats}, {date}. Κενό = το ενσωματωμένο κείμενο.",
      "tpl.ack": "Ευχαριστήριο για χειρόγραφο", "tpl.no": "Απόρριψη", "tpl.yes": "Έγκριση", "tpl.con": "Συμβόλαιο", "tpl.days": "Σήμανση υποβολής μετά από (ημέρες)",
      "tpl.ack.text": "Αγαπητέ/ή {name},\n\nσας ευχαριστούμε που μας στείλατε το «{title}». Το λάβαμε και θα το διαβάσουμε με προσοχή. Συνήθως απαντάμε μέσα σε {days} ημέρες.\n\nΜε εκτίμηση,\n{imprint}",
      "tpl.no.text": "Αγαπητέ/ή {name},\n\nσας ευχαριστούμε που μας εμπιστευτήκατε το «{title}». Μετά από προσεκτική ανάγνωση αποφασίσαμε να μην το εκδώσουμε. Δεν είναι κρίση για την αξία του: μπορούμε να αναλάβουμε λίγα βιβλία κάθε χρόνο. Σας ευχόμαστε να βρει το σωστό σπίτι.\n\nΜε εκτίμηση,\n{imprint}",
      "tpl.yes.text": "Αγαπητέ/ή {name},\n\nδιαβάσαμε το «{title}» με μεγάλη χαρά και θα θέλαμε να μιλήσουμε για την έκδοσή του. Πότε θα σας βόλευε να συναντηθούμε ή να μιλήσουμε;\n\nΜε εκτίμηση,\n{imprint}",
      "tpl.con.text": "ΣΥΜΒΑΣΗ ΕΚΔΟΣΗΣ (σχέδιο)\n\nΗμερομηνία: {date}\n\nΜεταξύ {imprint} (ο Εκδότης) και {name} (ο Συγγραφέας).\n\n1. Το έργο. Ο Συγγραφέας παραχωρεί στον Εκδότη το δικαίωμα να εκδώσει το «{title}» στις εξής μορφές: {formats}.\n2. Δικαιώματα. Ο Εκδότης καταβάλλει στον Συγγραφέα {pct}% επί {base} για κάθε αντίτυπο που πωλείται, με εκκαθάριση τουλάχιστον μία φορά τον χρόνο.\n3. Προκαταβολή. Με την υπογραφή ο Εκδότης καταβάλλει προκαταβολή {adv}, που συμψηφίζεται με τα δικαιώματα.\n4. Διάρκεια και περιοχή: ______\n5. Παράδοση και έγκριση του χειρογράφου: ______\n6. Τα δικαιώματα επιστρέφουν στον Συγγραφέα αν το έργο μείνει εξαντλημένο για ______\n\nΤο σχέδιο αυτό είναι αφετηρία, όχι νομική συμβουλή: δώστε το για έλεγχο πριν την υπογραφή.\n\nΓια τον Εκδότη ______________          Ο Συγγραφέας ______________",
      "con.btn": "Συμβόλαιο στον Writer", "con.doc": "Συμβόλαιο · {t} · {n}", "con.base.list": "της τιμής καταλόγου", "con.base.net": "των καθαρών εισπράξεων",
      "kit.btn": "Πακέτο κυκλοφορίας στο Atelier", "pd.btn": "Είναι κοινό κτήμα;", "kit.lineOn": "Κυκλοφορεί {d}", "kit.lineMus": "Κυκλοφορεί {d} · κάνε pre-save", "kit.lineNow": "Κυκλοφορεί τώρα",
      "tab.posts": "Αναρτήσεις", "post.add": "+ Ανάρτηση", "post.none": "Σχεδίασε τις αναρτήσεις σου μία φορά: κείμενο, εικόνα και ημέρα. Την ημέρα τους οι Εκδόσεις τις δείχνουν ως έτοιμες (και το Ημερολόγιο τις γράφει)· τις δημοσιεύεις από τη σελίδα κάθε δικτύου, με το κείμενο ήδη μέσα.",
      "post.due": "Για τώρα", "post.next": "Επόμενες", "post.done": "Δημοσιεύτηκαν", "post.dueN": "{n} αναρτήσεις για δημοσίευση", "post.title": "Ανάρτηση",
      "post.d": "Ημέρα", "post.at": "Ώρα (προαιρετικά)", "post.ti": "Για τον τίτλο (προαιρετικά)", "post.noTi": "(κανένας)", "post.tx": "Κείμενο",
      "post.start": "Ξεκίνα από τον τίτλο", "post.nets": "Πού", "post.img": "Εικόνα", "post.imgNone": "Χωρίς εικόνα", "post.imgCov": "Το εξώφυλλο του τίτλου",
      "post.imgFile": "Από τα Αρχεία…", "post.imgKeep": "Η εικόνα που διάλεξες πριν", "post.over": "{n} πάνω από τους {max} χαρακτήρες του {net}",
      "post.len": "{n} χαρακτήρες", "post.go": "Αντιγραφή και άνοιγμα {net}", "post.goHome": "Αντιγραφή και άνοιγμα {net} (επικόλλησε το κείμενο εκεί)",
      "post.noMast": "Όρισε τον διακομιστή σου στο Mastodon στις Ρυθμίσεις για να ανοίγει από εδώ.", "post.copy": "Αντιγραφή κειμένου", "post.copyImg": "Αντιγραφή εικόνας", "post.saveImg": "Αποθήκευση εικόνας",
      "post.imgCopied": "Η εικόνα αντιγράφηκε", "post.imgFail": "Η εικόνα δεν αντιγράφηκε: αποθήκευσέ την.",
      "post.mark": "Δημοσιεύτηκε", "post.unmark": "Δεν δημοσιεύτηκε ακόμα", "post.del": "Διαγραφή", "post.deleted": "Η ανάρτηση διαγράφηκε", "post.need": "Γράψε κείμενο ή διάλεξε εικόνα.",
      "post.needDay": "Διάλεξε ημέρα.", "post.saved": "Η ανάρτηση σχεδιάστηκε", "post.link": "Σχεδίασε ανάρτηση…", "post.mast": "Ο διακομιστής σου στο Mastodon (π.χ. mastodon.social)",
      "net.mastodon": "Mastodon", "net.bluesky": "Bluesky", "net.x": "X", "net.threads": "Threads", "net.facebook": "Facebook", "net.linkedin": "LinkedIn", "net.instagram": "Instagram",
      "sec.rc": "Αντίτυπα κριτικής και κριτικές", "rc.none": "Ποιος πήρε το βιβλίο για κριτική και τι έγραψε. Υπενθύμιση έρχεται 3 εβδομάδες μετά την αποστολή.",
      "rc.add": "+ Αντίτυπο κριτικής", "rc.n": "Όνομα", "rc.out": "Μέσο (εφημερίδα, blog, εκπομπή)", "rc.email": "E-mail", "rc.d": "Στάλθηκε",
      "rc.st": "Κατάσταση", "rc.st.sent": "Στάλθηκε", "rc.st.rev": "Έγραψε κριτική", "rc.st.no": "Χωρίς κριτική",
      "rc.url": "Σύνδεσμος της κριτικής (https)", "rc.q": "Απόσπασμα", "rc.rd": "Ημερομηνία κριτικής", "rc.fu": "Υπενθύμιση {d}",
      "rc.late": "για υπενθύμιση", "rc.follow": "Υπενθύμιση με e-mail", "rc.copyQ": "Αντιγραφή αποσπασμάτων",
      "rc.badUrl": "Ο σύνδεσμος πρέπει να αρχίζει με https://", "rc.del": "Διαγραφή",
      "rc.fuSubj": "«{title}»", "rc.fuBody": "Αγαπητέ/ή {name},\n\nελπίζω το «{title}» να έφτασε καλά. Αν προλάβατε να το διαβάσετε, θα χαιρόμασταν πολύ να μάθουμε τη γνώμη σας, και να μοιραστούμε την κριτική σας αν γράψετε.\n\nΜε εκτίμηση,\n{imprint}",
      "send.title": "Στείλε σε άλλες εφαρμογές", "send.hint": "Τίποτα δεν αποθηκεύεται στην άλλη εφαρμογή πριν το αποθηκεύσεις εκεί. Το κατάστημά σου παίρνει πρόχειρο που το δημοσιεύεις εσύ.",
      "send.fmt": "Μορφή", "send.noFmt": "Πρόσθεσε πρώτα μια μορφή.", "send.shop": "Πρόχειρο στο κατάστημά μου", "send.stock": "Είδος στο Απόθεμα",
      "send.news": "Μπλοκ στο Newsletter", "send.pr": "Δελτίο τύπου στο Writer", "send.noApp": "Η εφαρμογή δεν άνοιξε από εδώ.",
      "send.linked": "Στο κατάστημα: προϊόν #{id}", "send.open": "Άνοιγμα στο κατάστημα",
      "shop.title": "Πρόχειρο στο κατάστημα · {fmt}", "shop.acct": "Κατάστημα",
      "shop.none": "Σύνδεσε πρώτα το κατάστημά σου WooCommerce, στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες. Τα κλειδιά σου μένουν στις συσκευές σου.",
      "shop.connect": "Συνδεδεμένες υπηρεσίες",
      "shop.what": "Το orOS φτιάχνει πρόχειρο προϊόν με όνομα, SKU (το ISBN), τιμή, κείμενο οπισθόφυλλου, βάρος και διαστάσεις. Εικόνες, κατηγορίες και απόθεμα τα βάζεις στο κατάστημα και το δημοσιεύεις από εκεί.",
      "shop.go": "Δημιουργία πρόχειρου", "shop.busy": "Μιλάω με το κατάστημα…", "shop.done": "Έγινε το πρόχειρο: προϊόν #{id}.",
      "shop.exists": "Το κατάστημα έχει ήδη προϊόν με αυτό το ISBN ({name}, #{id}). Το orOS το συνέδεσε με αυτή τη μορφή και δεν έφτιαξε τίποτα.",
      "shop.cur": "Το κατάστημα πουλά σε {shop} και οι τιμές σου είναι σε {mine}, οπότε το πρόχειρο μένει χωρίς τιμή.",
      "shop.dup": "Το κατάστημα το αρνήθηκε: το ISBN υπάρχει ήδη ως SKU (ίσως σε προϊόν στα διαγραμμένα).",
      "shop.err.offline": "Είσαι εκτός σύνδεσης.", "shop.err.auth": "Το κατάστημα δεν δέχτηκε τα κλειδιά. Έλεγξέ τα στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "shop.err.notfound": "Δεν βρέθηκε το REST API του καταστήματος σε αυτή τη διεύθυνση.", "shop.err.network": "Το κατάστημα δεν απάντησε.",
      "shop.err.relay": "Το κατάστημα δεν απαντά σε αυτόν τον browser και δεν απάντησε ούτε το relay του orOS.",
      "shop.err.server": "Το κατάστημα απάντησε με σφάλμα.", "shop.err.busy": "Το κατάστημα ζητά λίγη αναμονή.",
      "shop.err.keys": "Αυτή η συσκευή δεν έχει τα κλειδιά του καταστήματος.", "shop.err.denied": "Το orOS δεν επιτρέπει αυτή την κλήση.",
      "shop.err.gone": "Αυτό το κατάστημα αποσυνδέθηκε.", "shop.err.bad": "Κάτι πήγε στραβά.",
      "fs.btn": "Από το κατάστημα", "fs.title": "Από το κατάστημα",
      "fs.what": "Το orOS διαβάζει τα βιβλία του καταστήματός σου και δείχνει τι διαφέρει εδώ: σύνδεση, τιμή, βάρος, διαστάσεις, και κείμενο οπισθόφυλλου ή συγγραφέα όπου οι Εκδόσεις δεν έχουν. Δεν αλλάζει τίποτα μέχρι να το τσεκάρεις και να πατήσεις Πάρ' τα. Βιβλία άλλων εκδοτών (άλλη μάρκα, ή από τροφοδοσία βιβλίων) και προϊόντα χωρίς ISBN μένουν έξω.",
      "fs.read": "Διάβασε το κατάστημα", "fs.reading": "Διαβάζω το κατάστημα… {n} προϊόντα", "fs.brand": "Μόνο η μάρκα", "fs.allBrands": "Όλες οι μάρκες",
      "fs.none": "Τίποτα να πάρεις: οι Εκδόσεις συμφωνούν ήδη με το κατάστημα.", "fs.upd": "Αλλαγές στους τίτλους σου", "fs.add": "Βιβλία του καταστήματος που δεν έχουν οι Εκδόσεις",
      "fs.addHint": "Το καθένα γίνεται νέος τίτλος (κατάσταση ιδέα) με μία μορφή, συνδεδεμένη με το προϊόν.",
      "fs.skip": "Έμειναν έξω: {brand} άλλης μάρκας, {feed} από τροφοδοσία βιβλίων, {isbn} χωρίς ISBN.",
      "fs.k.wp": "Σύνδεση με το προϊόν #{now}", "fs.k.price": "Τιμή", "fs.k.wt": "Βάρος (g)", "fs.k.w": "Πλάτος (mm)", "fs.k.h": "Ύψος (mm)", "fs.k.sp": "Ράχη (mm)",
      "fs.k.blurb": "Κείμενο οπισθόφυλλου (κενό εδώ)", "fs.k.by": "Συγγραφέας (κανείς εδώ): {now}",
      "fs.go": "Πάρ' τα τσεκαρισμένα", "fs.done": "Πάρθηκαν: {n} αλλαγές, {a} νέοι τίτλοι.", "fs.cur": "Το κατάστημα πουλά σε {shop}, οι Εκδόσεις σε {mine}: οι τιμές μένουν έξω.",
      "shop.err.unknown": "Το κατάστημα δεν το επιβεβαίωσε. Το πρόχειρο ίσως υπάρχει ήδη: κοίτα στο κατάστημά σου πριν ξαναδοκιμάσεις.",
      "news.btn": "Δες το βιβλίο",
      "pr.head": "ΔΕΛΤΙΟ ΤΥΠΟΥ", "pr.lead": "Κυκλοφορεί το «{t}» του/της {a}.", "pr.leadNoA": "Κυκλοφορεί το «{t}».",
      "pr.leadImp": "Οι εκδόσεις {imp} παρουσιάζουν το «{t}» του/της {a}.", "pr.leadImpNoA": "Οι εκδόσεις {imp} παρουσιάζουν το «{t}».", "pr.rel": "Ημερομηνία κυκλοφορίας: {d}.",
      "pr.about": "Για τον συγγραφέα", "pr.details": "Στοιχεία", "pr.pages": "{n} σελίδες", "pr.contact": "Επικοινωνία", "pr.docTitle": "Δελτίο τύπου: {t}",
      "cost.tab": "Κόστος & αποτέλεσμα", "cost.sec": "Κόστος & αποτέλεσμα",
      "cost.intro": "Τι κόστισε κάθε βιβλίο και τι απέφερε, όπως τα διαβάζει από το κατάστημά σου: το Production Ledger (πρόσθετο Noxpress) κρατά τις πωλήσεις και τα κόστη, το Revenue Splitter τα μερίδια των δημιουργών. Τα ποσά είναι χωρίς ΦΠΑ· μεταφορικά, αναλώσιμα και προμήθειες μοιράζονται στα βιβλία όπως τα μοιράζει το ledger. Εδώ δεν κρατιέται τίποτα: κάθε ανάγνωση δείχνει το κατάστημα όπως είναι τώρα.",
      "cost.left": "Τα κόστη που μοιράζονται στις παραγγελίες του μήνα (μεταφορικά, αναλώσιμα, προμήθειες πληρωμών) και τα γενικά έξοδα δεν ανήκουν σε ένα βιβλίο, γι' αυτό δεν μετρούν εδώ.",
      "cost.none": "Σύνδεσε πρώτα το κατάστημα WooCommerce στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.", "cost.open": "Άνοιγμα Συνδεδεμένων υπηρεσιών",
      "cost.noShell": "Άνοιξε τις Εκδόσεις από την επιφάνεια εργασίας του orOS για να διαβαστεί το κατάστημα.",
      "cost.read": "Ανάγνωση από το κατάστημα", "cost.again": "Νέα ανάγνωση", "cost.reading": "Ανάγνωση του καταστήματος…", "cost.readAt": "Διαβάστηκε {when} από {shop}.",
      "cost.acct": "Κατάστημα", "cost.noFmt": "Καμία μορφή αυτού του βιβλίου δεν είναι ακόμα στο κατάστημα. Στείλε μια μορφή στο κατάστημα (Στείλε σε άλλες εφαρμογές › Πρόχειρο στο κατάστημά μου) ή δώσε στο προϊόν του καταστήματος το ίδιο ISBN ως SKU.",
      "cost.nothing": "Το κατάστημα δεν έχει ακόμα πωλήσεις ή κόστη για αυτό το βιβλίο.",
      "cost.inc": "Έσοδα", "cost.costs": "Κόστη", "cost.shares": "Μερίδια δημιουργών", "cost.net": "Αποτέλεσμα",
      "cost.sales": "Πωλήσεις καταστήματος · {n} αντίτυπα", "cost.trade": "Βιβλιοπωλεία (χονδρική) · {n} αντίτυπα", "cost.offsite": "Πωλήσεις εκτός καταστήματος",
      "cost.sharesHint": "Όπως τα μετρά το Revenue Splitter, πωλήσεις από {d}. Τα μερίδια του εκδότη (εσύ) φαίνονται αλλά δεν αφαιρούνται.",
      "cost.own": "εσύ", "cost.span": "Εγγραφές από {from} έως {to}.",
      "cost.rsErr": "Το Revenue Splitter δεν απάντησε, οπότε τα μερίδια των δημιουργών δεν μετρούν.",
      "cost.skuErr": "Κάποια προϊόντα του καταστήματος δεν βρέθηκαν με το ISBN τους· οι μορφές που στάλθηκαν στο κατάστημα μετρούν κανονικά.",
      "cost.listNone": "Κανένας τίτλος δεν έχει ακόμα πωλήσεις ή κόστη στο κατάστημα. Ένας τίτλος μετρά μόλις μια μορφή του είναι στο κατάστημα (Πρόχειρο στο κατάστημά μου ή το ίδιο ISBN ως SKU).",
      "cost.col.t": "Τίτλος", "cost.col.n": "Αντίτυπα", "cost.total": "Αποτέλεσμα",
      "cost.cat.printing": "Εκτύπωση", "cost.cat.editing": "Επιμέλεια και διόρθωση", "cost.cat.design": "Σχέδιο και εικονογράφηση",
      "cost.cat.sound": "Ήχος και mastering", "cost.cat.isbn": "ISBN και άδειες", "cost.cat.shipping": "Μεταφορικά",
      "cost.cat.consumables": "Αναλώσιμα", "cost.cat.promotion": "Προώθηση", "cost.cat.events": "Εκδηλώσεις",
      "cost.cat.payment_fees": "Προμήθειες πληρωμών", "cost.cat.creators": "Δημιουργοί", "cost.cat.general": "Άλλο",
      "cost.inv": "παραστατικό {n}",
      "cost.per": "Περίοδος", "cost.per.all": "Από την αρχή του ledger", "cost.per.year": "Φέτος", "cost.per.last": "Πέρσι",
      "cost.how": "Όπως τα μετρά το Production Ledger στο site, χωρίς ΦΠΑ: τα κόστη του βιβλίου, το μερίδιό του στα μεταφορικά, αναλώσιμα και προμήθειες πληρωμών κάθε μήνα (ανάλογα με τις παραγγελίες όπου ήταν), τα μερίδια δημιουργών από το Revenue Splitter και τα μεταφορικά που πλήρωσαν οι πελάτες γι' αυτό. Τα γενικά έξοδα δεν ανήκουν σε ένα βιβλίο: η καρτέλα τα προσθέτει μία φορά, κάτω από όλους τους τίτλους.",
      "cost.noRep": "Το Production Ledger αυτού του καταστήματος είναι παλαιότερο από το 1.1, οπότε φαίνονται μόνο τα άμεσα κόστη και οι πωλήσεις του βιβλίου. Ενημέρωσέ το στο site για την πλήρη εικόνα (μοιρασμένα κόστη, ΦΠΑ, νεκρό σημείο).",
      "cost.repCur": "Η αναφορά του καταστήματος είναι σε άλλο νόμισμα από των Εκδόσεων: φαίνονται μόνο τα άμεσα κόστη.",
      "cost.since": "Από την αρχή του ledger: {v}.", "cost.be": "Χρειάζονται ακόμα {n} αντίτυπα για να καλυφθεί το κόστος.",
      "cost.shipIn": "Μεταφορικά που πλήρωσαν οι πελάτες", "cost.shipOut": "Μεταφορικά (μερίδιο στα τιμολόγια courier)",
      "cost.cons": "Αναλώσιμα (μερίδιο)", "cost.fees": "Προμήθειες πληρωμών (μερίδιο)", "cost.creators": "Μερίδια δημιουργών (Revenue Splitter)",
      "cost.roy": "Δικαιώματα σε {n} ({pct}%, από τους όρους του τίτλου)", "cost.adv": "η προκαταβολή, δεν έχει καλυφθεί ακόμα",
      "cost.royHint": "Δικαιώματα από τους όρους του τίτλου: το Revenue Splitter δεν πληρώνει κανέναν για αυτό το βιβλίο και δεν υπάρχει κόστος «Δημιουργοί», οπότε υπολογίζονται εδώ από τους όρους (ενότητα Δικαιώματα) και τα αντίτυπα που πουλήθηκαν.",
      "cost.noCosts": "Δεν έχουν καταγραφεί ακόμα κόστη για αυτό το βιβλίο.", "cost.who": "Ποιος παίρνει μερίδιο",
      "cost.vat": "ΦΠΑ", "cost.vatOut": "ΦΠΑ πωλήσεων", "cost.vatIn": "ΦΠΑ εξόδων", "cost.vatDue": "Διαφορά (οφείλεται στην εφορία)",
      "cost.vatHint": "Ο ΦΠΑ δεν είναι έσοδο ούτε κόστος: περνά στην εφορία. Το αποτέλεσμα πιο πάνω είναι χωρίς αυτόν.",
      "cost.view": "Προβολή", "cost.view.own": "Εγώ προσωπικά", "cost.view.total": "Σύνολο έργου",
      "cost.cofund": "Πλήρωσαν συμπαραγωγοί", "cost.cofundOwn": "Από αυτά τα κόστη οι συμπαραγωγοί πλήρωσαν {v}: δεν μετρούν ως δικά σου.",
      "cost.totalHint": "Σύνολο έργου: όλα τα κόστη, μαζί με ό,τι πλήρωσαν οι συμπαραγωγοί· τα μερίδια των δημιουργών μένουν μέσα στο έργο, γι' αυτό δεν αφαιρούνται.",
      "cost.hist": "Με ιστορικά κόστη", "cost.histSec": "Ιστορικά κόστη (πριν από την αρχή του ledger)",
      "cost.histOld": "Τα ιστορικά κόστη χρειάζονται Production Ledger 1.4 ή νεότερο στο κατάστημα.",
      "cost.histHint": "Ιστορικά κόστη είναι οι εγγραφές του ledger με την ένδειξη «Ιστορική»: ό,τι κόστισε ένα βιβλίο πριν ξεκινήσει το ledger, όποια κι αν είναι η ημερομηνία τους. Με τον διακόπτη ανοιχτό μετρούν στο αποτέλεσμα, στο αποτέλεσμα από την αρχή και στα αντίτυπα που λείπουν· η αναφορά του ledger στο site τα αφήνει έξω.",
      "ana.sec": "Ανάλυση τίτλου",
      "ana.none": "Η ανάλυση τίτλου θέλει Production Ledger 1.3 ή νεότερο στο κατάστημα.",
      "ana.sold": "{n} αντίτυπα πουλήθηκαν, {v} καθαρά",
      "ana.free": "{n} δωρεάν",
      "ana.stock": "{n} σε στοκ",
      "ana.ch": "Κανάλια πώλησης",
      "ana.dl": "Τρόπος παράδοσης",
      "ana.events": "Εκδηλώσεις:",
      "ana.stores": "Παρακαταθήκες ανά βιβλιοπωλείο",
      "ana.freeWhere": "Πού πήγαν τα δωρεάν αντίτυπα",
      "ana.freeHint": "Από το μητρώο αντιτύπων του Revenue Splitter: εκτός ποσοστών, αφαιρούνται από το στοκ.",
      "ana.dlHint": "Τα αντίτυπα που δίνεις χέρι με χέρι μετρούν όταν η παραγγελία έχει «Παράδοση από τον εκδότη» και σε κάθε πώληση σε εκδήλωση. Οι παλιές πωλήσεις από εισαγωγή δεν έχουν στοιχείο παράδοσης.",
      "ana.promo": "Κόστος προώθησης ανά υλικό",
      "ana.noPromo": "Δεν έχει περαστεί ακόμη κόστος προώθησης για αυτόν τον τίτλο.",
      "ana.other": "Άλλο έξοδο προώθησης",
      "ana.col.ch": "Κανάλι",
      "ana.col.dl": "Τρόπος",
      "ana.col.q": "Αντίτυπα",
      "ana.col.net": "Καθαρά",
      "ana.col.vat": "ΦΠΑ",
      "ana.col.item": "Υλικό",
      "ana.col.store": "Βιβλιοπωλείο",
      "ana.col.given": "Δόθηκαν",
      "ana.col.sold": "Πουλήθηκαν",
      "ana.col.ret": "Επιστράφηκαν",
      "ana.col.shelf": "Στο ράφι",
      "ana.col.owed": "Οφείλεται",
      "ana.col.year": "Έτος",
      "ana.col.unit": "Κόστος τεμαχίου",
      "ana.ch.full": "e-shop, πλήρης τιμή",
      "ana.ch.discount": "e-shop, με έκπτωση",
      "ana.ch.bundle": "e-shop, σε πακέτο (bundle)",
      "ana.ch.free_order": "e-shop, δωρεάν παραγγελία",
      "ana.ch.import": "Παλιές πωλήσεις (εισαγωγή)",
      "ana.ch.event": "Εκθέσεις και φεστιβάλ",
      "ana.ch.trade": "Βιβλιοπωλεία, απευθείας αγορά",
      "ana.ch.consignment": "Βιβλιοπωλεία, παρακαταθήκη (πουλήθηκαν)",
      "ana.ch.author_buy": "Αγορά από τον συγγραφέα",
      "ana.ch.free": "Δωρεάν αντίτυπα (μητρώο)",
      "ana.dl.allover": "Αποστολή με Allover",
      "ana.dl.boxnow": "Αποστολή με BOX NOW",
      "ana.dl.warehouse": "Παραλαβή από την αποθήκη",
      "ana.dl.grafo": "Παραλαβή από το GrafoExMachina",
      "ana.dl.pickup_other": "Άλλη παραλαβή",
      "ana.dl.hand": "Χέρι με χέρι από τον εκδότη",
      "ana.dl.none": "Χωρίς στοιχείο παράδοσης",
      "ana.dl.other": "Άλλος τρόπος",
      "ana.ft.promo": "Προώθηση / δώρο",
      "ana.ft.review": "Κριτική / Τύπος",
      "ana.ft.legal": "Νόμιμη κατάθεση",
      "ana.ft.author_free": "Αντίτυπα συγγραφέα",
      "ana.day": "Ημερομηνία",
      "ana.apply": "Πέρασε το πακέτο προώθησης ({v})",
      "ana.badDay": "Διάλεξε ημερομηνία.",
      "ana.promoPrev": "Θα γραφτούν στο κατάστημα {n} καταχωρίσεις προώθησης, σύνολο {v}.",
      "ana.promoNone": "Το πακέτο είχε ήδη περαστεί για αυτόν τον τίτλο εκείνη τη μέρα: δεν γράφεται τίποτα.",
      "ana.promoDone": "Γράφτηκαν στο κατάστημα {n} καταχωρίσεις προώθησης, σύνολο {v}.",
      "ana.confirm": "Επιβεβαίωση",
      "ana.cancel": "Άκυρο",
      "ana.fail": "Το κατάστημα το αρνήθηκε ({why}). Δεν γράφτηκε τίποτα.",
      "ana.sale": "Πώληση σε εκδήλωση",
      "ana.event": "Εκδήλωση",
      "ana.qty": "Αντίτυπα",
      "ana.price": "Τιμή τεμαχίου με ΦΠΑ",
      "ana.priceShop": "τιμή καταστήματος",
      "ana.pay": "Πληρωμή",
      "ana.cash": "Μετρητά",
      "ana.card": "Κάρτα",
      "ana.note": "Σημείωση",
      "ana.saleGo": "Έλεγχος πώλησης",
      "ana.badSale": "Συμπλήρωσε την εκδήλωση, ημερομηνία όχι στο μέλλον, 1–999 αντίτυπα και σωστή τιμή.",
      "ana.salePrev": "Θα γίνει στο κατάστημα ολοκληρωμένη παραγγελία «{e}» αξίας {v}.",
      "ana.saleDone": "Καταγράφηκε ως παραγγελία #{n}, {v}.",
      "ana.saleHint": "Γίνεται κανονική ολοκληρωμένη παραγγελία με παράδοση χέρι με χέρι: το στοκ και τα μερίδια του Revenue Splitter μετράνε όπως πάντα. Δεν φεύγει κανένα e-mail.",
      "ana.rates": "Τιμοκατάλογος προώθησης",
      "ana.mats": "Κόστος προώθησης ανά υλικό και έτος",
      "ana.inPkg": "{n} ανά τίτλο",
      "ana.from": "από {d}",
      "ana.vatR": "ΦΠΑ {r}%",
      "ana.pkg": "Το πακέτο προώθησης κοστίζει σήμερα {v} ({n} καθαρά).",
      "ana.newPrice": "Νέα τιμή ή νέο υλικό",
      "ana.newItem": "Νέο υλικό…",
      "ana.key": "Κλειδί (a-z, 0-9, _)",
      "ana.label": "Όνομα",
      "ana.from0": "Ισχύει από",
      "ana.net": "Τιμή τεμαχίου (καθαρή)",
      "ana.vat": "ΦΠΑ %",
      "ana.sup": "Προμηθευτής",
      "ana.inv": "Τιμολόγιο",
      "ana.save": "Αποθήκευση τιμής",
      "ana.badRate": "Έλεγξε υλικό, ημερομηνία και ποσό (έως 4 δεκαδικά).",
      "ana.ratePrev": "{k}: {v} καθαρά από {d}, ΦΠΑ {r}%. Οι παλιές τιμές μένουν στο ιστορικό.",
      "ana.rateDone": "Η τιμή αποθηκεύτηκε στο κατάστημα.",
      "ana.rateHint": "Μια νέα τιμή δεν σβήνει την παλιά: ξεκινά από μια ημερομηνία, ώστε να φαίνεται η αλλαγή του κόστους από χρονιά σε χρονιά.",
      "cost.other": "Άλλα προϊόντα του καταστήματος ({n})", "cost.general": "Γενικά έξοδα",
      "cost.err.nopl": "Αυτό το κατάστημα δεν απαντά ως Production Ledger. Εγκατάστησέ το (1.0 ή νεότερο) και άνοιξε τη λειτουργία orOS.",
      "cost.err.cur": "Το κατάστημα μετρά σε {c}, οι Εκδόσεις σε {cur}: δεν διαβάστηκε τίποτα. Άλλαξε το νόμισμα στις ρυθμίσεις των Εκδόσεων.",
      "cost.err.big": "Πάνω από {n} εγγραφές: η ανάγνωση σταμάτησε.",
      "cost.err.auth": "Το κατάστημα απέρριψε το κλειδί. Έλεγξέ το στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες (αρκεί κλειδί ανάγνωσης).",
      "cost.err.keys": "Αυτή η συσκευή δεν έχει ακόμα το κλειδί του καταστήματος. Πέρασέ το στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "cost.err.offline": "Είσαι εκτός σύνδεσης.", "cost.err.busy": "Το κατάστημα ζητά να πάμε πιο αργά. Δοκίμασε ξανά σε ένα λεπτό.",
      "cost.err.other": "Δεν ήταν δυνατή η σύνδεση με το κατάστημα. Δοκίμασε αργότερα.",
      "set.own": "Άλλα ονόματα με τα οποία εμφανίζεσαι", "set.ownHint": "Χωρισμένα με κόμμα. Τα μερίδια του Revenue Splitter σε αυτά τα ονόματα, και στο όνομα εκδότη, είναι δικά σου: δεν μετρούν ως κόστος.",
      "set.title": "Ρυθμίσεις", "set.cur": "Νόμισμα για τις τιμές", "set.imp": "Όνομα εκδότη",
      "set.impHint": "Μπαίνει σε εξώφυλλα και δελτία τύπου.", "set.done": "Αποθηκεύτηκε",
      "toast.copied": "Αντιγράφηκε", "toast.saved": "Αποθηκεύτηκε", "toast.exported": "Αποθηκεύτηκε",
      "full": "Ο χώρος αποθήκευσης της συσκευής γέμισε. Η αλλαγή δεν αποθηκεύτηκε.",
      // wave M1: music releases
      "kind.book": "Βιβλία",
      "kind.mus": "Μουσική",
      "new.type": "Είδος",
      "new.book": "Βιβλίο",
      "new.mus": "Μουσική: {k}",
      "new.artist": "Καλλιτέχνης (προαιρετικό)",
      "mt.single": "Single",
      "mt.ep": "EP",
      "mt.album": "Άλμπουμ",
      "mt.comp": "Συλλογή",
      "sec.mainMus": "Η κυκλοφορία",
      "sec.rel": "Στοιχεία κυκλοφορίας",
      "f.mtk": "Είδος",
      "f.lbl": "Δισκογραφική (label)",
      "f.gen": "Είδος μουσικής",
      "f.pl": "Γραμμή ℗ (σε ποιον ανήκει η ηχογράφηση)",
      "f.cl": "Γραμμή © (σε ποιον ανήκουν το artwork και τα κείμενα)",
      "role.mus.a": "Καλλιτέχνης",
      "sec.trk": "Κομμάτια",
      "trk.none": "Δεν υπάρχουν ακόμα κομμάτια. Πρόσθεσε ένα, ή επικόλλησε όλη τη λίστα μαζί.",
      "trk.add": "+ Κομμάτια",
      "trk.addTitle": "Προσθήκη κομματιών",
      "trk.lines": "Τίτλοι κομματιών",
      "trk.linesHint": "Ένα κομμάτι ανά γραμμή. Αν στο τέλος υπάρχει διάρκεια (3:45), διαβάζεται κι αυτή.",
      "trk.ph": "1. Πρώτο τραγούδι 3:45\n2. Δεύτερο τραγούδι 4:02",
      "trk.total": "{n} κομμάτια · {time}",
      "trk.n": "{n} κομμάτια",
      "trk.noIsrc": "χωρίς ISRC",
      "trk.t": "Τίτλος",
      "trk.ver": "Εκδοχή (π.χ. Radio edit)",
      "trk.art": "Καλλιτέχνης, αν δεν είναι της κυκλοφορίας",
      "trk.isrc": "ISRC",
      "trk.dur": "Διάρκεια (λ:δδ)",
      "trk.durBad": "Γράψε τη διάρκεια ως λ:δδ, για παράδειγμα 3:45.",
      "trk.lang": "Γλώσσα στίχων",
      "trk.ex": "Ακατάλληλοι στίχοι (explicit)",
      "trk.up": "Πάνω",
      "trk.down": "Κάτω",
      "trk.del": "Αφαίρεση κομματιού",
      "trk.lyr": "Στίχοι",
      "trk.music": "Στη Μουσική",
      "trk.removed": "Το κομμάτι αφαιρέθηκε",
      "isrc.len": "Το ISRC έχει 12 χαρακτήρες: CC-XXX-YY-NNNNN.",
      "isrc.shape": "Δεν είναι ISRC: 2 γράμματα, μετά 3 γράμματα ή ψηφία, μετά 7 ψηφία.",
      "isrc.ok": "Έγκυρο ISRC.",
      "isrc.noPrefix": "Πρόσθεσε το πρόθεμα ISRC σου στην καρτέλα Κωδικοί, ή γράψε τον κωδικό που σου έδωσε ο διανομέας.",
      "isrc.full": "Δεν έμεινε ελεύθερο ISRC για φέτος στα προθέματά σου.",
      "code.next": "Επόμενος ελεύθερος",
      "code.pick": "Ποιο πρόθεμα;",
      "code.clash": "Χρησιμοποιείται ήδη: {list}",
      "sec.med": "Εκδόσεις",
      "med.none": "Δεν υπάρχουν ακόμα εκδόσεις.",
      "med.add": "+ Έκδοση",
      "med.kind": "Έκδοση",
      "med.dig": "Ψηφιακή",
      "med.cd": "CD",
      "med.vin": "Βινύλιο",
      "med.cas": "Κασέτα",
      "med.ot": "Άλλη",
      "med.upc": "UPC / EAN",
      "med.cat": "Αριθμός καταλόγου",
      "med.dist": "Διανομέας",
      "med.del": "Αφαίρεση έκδοσης",
      "med.removed": "Η έκδοση αφαιρέθηκε",
      "upc.len": "Το UPC έχει 12 ψηφία, το EAN 13.",
      "upc.check": "Το ψηφίο ελέγχου δεν ταιριάζει: μήπως τυπογραφικό λάθος;",
      "upc.isbn": "Αυτό είναι ISBN (978 ή 979), όχι κωδικός κυκλοφορίας.",
      "upc.ok": "Έγκυρο {kind}.",
      "upc.noPrefix": "Πρόσθεσε το πρόθεμα GS1 σου στην καρτέλα Κωδικοί, ή γράψε τον κωδικό που σου έδωσε ο διανομέας.",
      "upc.full": "Τα προθέματα GS1 σου γέμισαν.",
      "gap.artist": "καλλιτέχνης",
      "gap.trk": "κομμάτια",
      "gap.isrc": "ISRC",
      "gap.dur": "διάρκειες κομματιών",
      "gap.ed": "έκδοση",
      "gap.upc": "UPC/EAN",
      "isrcp.title": "Προθέματα ISRC",
      "isrcp.add": "+ Πρόθεμα ISRC",
      "isrcp.none": "Αν έχεις δικό σου κωδικό καταχωρητή ISRC, πρόσθεσέ τον εδώ και κάθε κομμάτι παίρνει τον επόμενο ελεύθερο κωδικό. Αν τους κωδικούς τούς δίνει ο διανομέας, δεν χρειάζεται τίποτα εδώ.",
      "isrcp.prefix": "Πρόθεμα (χώρα και κωδικός καταχωρητή)",
      "isrcp.bad": "Γράψε 2 γράμματα για τη χώρα και 3 γράμματα ή ψηφία, για παράδειγμα GR-A1B.",
      "isrcp.used": "{n} κωδικοί σε χρήση",
      "isrcp.next": "Επόμενος ελεύθερος για το {y}:",
      "upcp.title": "Προθέματα UPC / EAN (GS1)",
      "upcp.add": "+ Πρόθεμα GS1",
      "upcp.none": "Αν έχεις πρόθεμα εταιρείας GS1, πρόσθεσέ το εδώ και κάθε έκδοση παίρνει τον επόμενο ελεύθερο κωδικό με το ψηφίο ελέγχου του.",
      "upcp.prefix": "Πρόθεμα εταιρείας GS1",
      "upcp.f": "Είδος κωδικού",
      "upcp.ean": "EAN-13 (13 ψηφία)",
      "upcp.upc": "UPC-A (12 ψηφία)",
      "upcp.bad": "Το πρόθεμα GS1 έχει 6 έως 11 ψηφία (και δεν είναι 978 ή 979).",
      "prefix.del": "Αφαίρεση προθέματος",
      "prefix.delAsk": "Να αφαιρεθεί το πρόθεμα {p}; Οι κωδικοί των κομματιών και των εκδόσεών σου μένουν όπως είναι.",
      "codex.title": "Κωδικοί κυκλοφορίας που χρησιμοποιήθηκαν αλλού",
      "codex.hint": "ISRC, UPC ή EAN που χρησιμοποίησες έξω από την εφαρμογή, ή χαλασμένοι: δεν προτείνονται ποτέ ως ελεύθεροι.",
      "codex.add": "+ Κωδικός",
      "codex.code": "ISRC ή UPC / EAN",
      "codex.bad": "Δεν είναι έγκυρο ISRC, UPC ή EAN.",
      "mclash.title": "Κωδικοί κυκλοφορίας σε περισσότερες από μία χρήσεις",
      "chk.code": "Έγκυρο {kind} {c}",
      // wave M2: credits and splits
      "sec.cr": "Συντελεστές",
      "sec.sw": "Ποσοστά δημιουργών (στίχοι και μουσική)",
      "sec.sm": "Ιδιοκτησία ηχογράφησης (master)",
      "cr.art": "Καλλιτέχνης",
      "cr.feat": "Συμμετοχή (feat.)",
      "cr.comp": "Συνθέτης",
      "cr.lyr": "Στιχουργός",
      "cr.arr": "Ενορχηστρωτής",
      "cr.prod": "Παραγωγός",
      "cr.mix": "Μίξη",
      "cr.mast": "Mastering",
      "cr.eng": "Ηχολήπτης",
      "cr.mus": "Μουσικός",
      "cr.o": "Άλλο",
      "cr.ins": "Όργανο ή ρόλος",
      "cr.add": "+ Συντελεστής",
      "cr.none": "Ποιος έπαιξε, έγραψε, έκανε παραγωγή, μίξη ή mastering.",
      "sw.soc": "Οργανισμός",
      "sw.add": "+ Δημιουργός",
      "sw.none": "Ποιος έγραψε το τραγούδι και το ποσοστό του (με τον οργανισμό συλλογικής διαχείρισης και το IPI του, αν έχει).",
      "sm.add": "+ Ιδιοκτήτης",
      "sm.none": "Σε ποιον ανήκει η ηχογράφηση και σε τι ποσοστό.",
      "sh.sumOk": "Σύνολο {s}%.",
      "sh.sumBad": "Σύνολο {s}%: τα ποσοστά πρέπει να κάνουν 100%.",
      "ss.btn": "Split sheet στον Writer",
      "ss.head": "Συμφωνία ποσοστών (split sheet): {t}",
      "ss.release": "Κυκλοφορία: {t}",
      "ss.version": "Εκδοχή: {v}",
      "ss.date": "Ημερομηνία: {d}",
      "ss.writers": "Ποσοστά δημιουργών (μουσική και στίχοι)",
      "ss.masters": "Ιδιοκτησία ηχογράφησης (master)",
      "ss.credits": "Συντελεστές",
      "ss.sum": "Σημείωση: τα ποσοστά κάνουν {s}, όχι 100%.",
      "ss.agree": "Με την υπογραφή του, καθένας συμφωνεί με τα παραπάνω ποσοστά για αυτό το κομμάτι.",
      "ss.sign": "Υπογραφή: ______________________    Ημερομηνία: ____________",
      "ss.doc": "Split sheet · {t}",
      "cr.all": "Ίδιοι συντελεστές και ποσοστά σε όλα τα κομμάτια",
      "cr.allNone": "Αυτή η κυκλοφορία έχει μόνο αυτό το κομμάτι.",
      "cr.allAsk": "Να αντιγραφούν οι συντελεστές, τα ποσοστά δημιουργών και η ιδιοκτησία του «{t}» στα άλλα {n} κομμάτια; Τα δικά τους αντικαθίστανται.",
      "cr.allGo": "Αντιγραφή",
      "cr.allDone": "Αντιγράφηκε σε {n} κομμάτια",
      "gap.splits": "ποσοστά που κάνουν 100%",
      "untitled": "Χωρίς τίτλο", "by": "του/της {list}"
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
  if (window.orosI18n) window.orosI18n.table(STR, APP_ID, LANG);
  var LOCALE = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");
  var TBL = STR[LANG] || STR.en;
  function t(k, vars) {
    var s = TBL[k] || STR.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  function fmtDate(ymd) {
    if (!C.okYmd(ymd)) return "";
    var p = ymd.split("-");
    try {
      return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" })
        .format(new Date(+p[0], +p[1] - 1, +p[2], 12));
    } catch (e) { return ymd; }
  }
  function applyI18n() {
    document.documentElement.lang = LANG;
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    [].forEach.call(document.querySelectorAll("[data-i18n-ph]"), function (n) { n.placeholder = t(n.getAttribute("data-i18n-ph")); });
    [].forEach.call(document.querySelectorAll("[data-i18n-label]"), function (n) {
      n.setAttribute("aria-label", t(n.getAttribute("data-i18n-label")));
      n.title = t(n.getAttribute("data-i18n-label"));
    });
    document.title = t("app.name") + " · orOS";
  }

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined && txt !== null) e.textContent = txt;
    return e;
  }
  function button(label, cls, fn) {
    var b = el("button", cls || "btn", label);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function field(label, input, hint) {
    var w = el("label", "fld");
    w.appendChild(el("span", "", label));
    w.appendChild(input);
    if (hint) w.appendChild(hint);
    return w;
  }
  function input(type, value, attrs) {
    var i = el(type === "textarea" ? "textarea" : "input");
    if (type !== "textarea") i.type = type;
    i.value = value === undefined || value === null ? "" : String(value);
    Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); });
    return i;
  }
  function select(options, value) {
    var s = el("select");
    options.forEach(function (o) {
      var op = el("option", "", o[1]);
      op.value = o[0];
      s.appendChild(op);
    });
    s.value = value;
    return s;
  }
  function personList(tt) {
    var a = C.authors(tt);
    return a.length ? a.join(", ") : "";
  }

  // ---------- 2. Storage, prefs, sync slice ----------
  var data = C.empty();
  var prefs = { tab: "titles", sort: "rel", st: "", kind: "", fp: "" };
  var view = { name: "list", id: "" };    // list | title | isbn | roy | subs | posts | cost
  var TABS = ["titles", "isbn", "roy", "subs", "posts", "cost"];

  // FBP: list filter by the fixed book price window
  var FP_CHIPS = ["in", "free", "nm"];
  function fpOf(tt) { return C.fixedPrice(tt, todayYmd()); }
  function fpMatch(tt, k) {
    var w = fpOf(tt);
    return k === "nm" ? w.noMonth && w.st === "in" : w.st === k;
  }
  function load() {
    try { data = C.normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null")); }
    catch (e) { data = C.empty(); }
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null") || {};
      if (TABS.indexOf(p.tab) >= 0) prefs.tab = p.tab;
      if (["rel", "t", "m"].indexOf(p.sort) >= 0) prefs.sort = p.sort;
      if (C.STATUS.indexOf(p.st) >= 0) prefs.st = p.st;
      if (p.kind === "book" || p.kind === "mus") prefs.kind = p.kind;
      if (FP_CHIPS.indexOf(p.fp) >= 0) prefs.fp = p.fp;
      // a distributor report's columns, as chosen last time (wave M4)
      if (p.dist && typeof p.dist.h === "string" && p.dist.h.length <= 2000 && p.dist.map && typeof p.dist.map === "object") {
        var dm = {};
        Object.keys(p.dist.map).slice(0, 20).forEach(function (k) { var v = p.dist.map[k]; if (/^[a-z]{2,8}$/.test(k) && Number.isInteger(v) && v >= -1 && v < 1000) dm[k] = v; });
        prefs.dist = { h: p.dist.h, map: dm, cur: typeof p.dist.cur === "string" && /^[A-Z]{3}$/.test(p.dist.cur) ? p.dist.cur : "" };
      }
    } catch (e) { /* defaults */ }
    view.name = prefs.tab === "titles" ? "list" : prefs.tab;
  }
  function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* not important */ } }
  function persist() {
    try { localStorage.setItem(STORAGE_KEY, C.serialize(data)); return true; }
    catch (e) { toast(t("full")); return false; }
  }
  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }
  // Every edit by the user ends here: write, then tell sync.
  function commit(next, keepEditor) {
    data = next;
    if (!persist()) return;
    var api = syncApi();
    if (api && typeof api.markDirty === "function") api.markDirty();
    if (keepEditor && view.name === "title") return;
    render();
  }
  function sliceGet() { return C.normalize(data); }
  function sliceSet(incoming) {
    var merged = C.merge(data, incoming);
    if (C.serialize(merged) === C.serialize(data)) return;
    var before = view.name === "title" ? JSON.stringify(C.find(data, "titles", view.id)) : "";
    data = merged;
    persist();
    if (view.name === "title") {
      var now = JSON.stringify(C.find(data, "titles", view.id));
      var typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (now === before || typing) return;
    }
    render();
  }
  function registerSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    try { api.registerSlice(APP_ID, sliceGet, sliceSet, STORAGE_KEY, C.merge); }
    catch (e) { /* engine busy: the next boot registers again */ }
  }

  // ---------- 3. Shell services ----------
  function dialogHost() {
    if (window.orosDialog) return window.orosDialog;
    try { return window.parent.orosDialog || null; } catch (e) { return null; }
  }
  function fsApi() {
    try {
      var f = window.parent && window.parent !== window ? window.parent.orosFS : null;
      return f && typeof f.writeBlob === "function" && typeof f.readBlob === "function" && typeof f.rm === "function" ? f : null;
    } catch (e) { return null; }
  }
  function localPickFile(accept) {
    return new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file";
      if (accept) inp.accept = accept;
      inp.style.display = "none";
      inp.addEventListener("change", function () {
        var f = inp.files && inp.files[0] ? inp.files[0] : null;
        inp.remove();
        resolve(f);
      });
      inp.addEventListener("cancel", function () { inp.remove(); resolve(null); });
      document.body.appendChild(inp);
      inp.click();
    });
  }
  function pickFile(accept) {
    var host = dialogHost();
    return Promise.resolve(host && typeof host.openFile === "function" ? host.openFile(accept) : localPickFile(accept));
  }
  function saveBlob(blob, filename, mime, ext) {
    var host = dialogHost();
    if (host && typeof host.saveFile === "function") {
      var types = [{ description: filename, accept: {} }];
      types[0].accept[mime] = [ext];
      return host.saveFile({ blob: blob, filename: filename, mime: mime, types: types })
        .then(function (r) { if (r && r.ok) toast(t("toast.exported")); });
    }
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 40000);
    toast(t("toast.exported"));
    return Promise.resolve();
  }
  function copyText(s) {
    function fallback() {
      var ta = el("textarea");
      ta.value = s;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) { /* nothing more to try */ }
      ta.remove();
      toast(t("toast.copied"));
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () { toast(t("toast.copied")); }, fallback);
    } else fallback();
  }
  function rnd6() {
    var a = new Uint8Array(6), out = "";
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 6; i++) a[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < a.length; j++) out += (a[j] % 36).toString(36);
    return out;
  }
  function safeName(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9Ͱ-Ͽ]+/g, "-")
      .replace(/^-+|-+$/g, "").slice(0, 60) || "book";
  }

  // ---------- 4. Titles list ----------
  var thumbUrls = [];
  function dropThumbs() { thumbUrls.forEach(function (u) { URL.revokeObjectURL(u); }); thumbUrls = []; }
  function coverInto(box, tt) {
    box.textContent = "📖";
    var fs = fsApi(), path = C.coverPath(tt.cov);
    if (!fs || !path) return;
    Promise.resolve(fs.readBlob(path)).then(function (b) {
      if (!b) return;
      var u = URL.createObjectURL(b);
      thumbUrls.push(u);
      var im = el("img");
      im.alt = "";
      im.src = u;
      box.textContent = "";
      box.appendChild(im);
    }).catch(function () { /* not synced yet: keep the icon */ });
  }

  function renderList() {
    var sec = $("view-list");
    sec.textContent = "";
    if (!data.titles.length) {
      var em = el("div", "empty");
      em.appendChild(el("p", "", t("empty.first")));
      em.appendChild(button(t("empty.first.btn"), "btn pri", newTitleDialog));
      em.appendChild(button(t("fs.btn"), "btn", fromShopDialog));
      sec.appendChild(em);
      return;
    }
    var tools = el("div", "list-tools");
    var q = input("search", listQ, { "aria-label": t("q.label"), placeholder: t("q.ph"), id: "q", autocomplete: "off" });
    q.addEventListener("input", function () { listQ = q.value; renderRows(); });
    var so = select([["rel", t("sort.rel")], ["t", t("sort.t")], ["m", t("sort.m")]], prefs.sort);
    so.setAttribute("aria-label", t("sort.label"));
    so.addEventListener("change", function () { prefs.sort = so.value; savePrefs(); renderRows(); });
    tools.appendChild(q);
    tools.appendChild(so);
    tools.appendChild(button(t("fs.btn"), "btn small", fromShopDialog));
    sec.appendChild(tools);
    var chips = el("div", "chips");
    [""].concat(C.STATUS).forEach(function (st) {
      var n = st ? data.titles.filter(function (x) { return x.st === st; }).length : data.titles.length;
      if (st && !n) return;
      var c = button((st ? t("st." + st) : t("f.all")) + " · " + n, "chip", function () {
        prefs.st = st;
        savePrefs();
        renderList();
      });
      c.setAttribute("aria-pressed", prefs.st === st ? "true" : "false");
      chips.appendChild(c);
    });
    sec.appendChild(chips);
    // wave M1: books / music, once there is a music release
    var nMus = data.titles.filter(C.isMusic).length;
    if (nMus) {
      var kc = el("div", "chips");
      [["", t("f.all"), data.titles.length], ["book", t("kind.book"), data.titles.length - nMus], ["mus", t("kind.mus"), nMus]].forEach(function (x) {
        var c = button(x[1] + " · " + x[2], "chip", function () { prefs.kind = x[0]; savePrefs(); renderList(); });
        c.setAttribute("aria-pressed", prefs.kind === x[0] ? "true" : "false");
        kc.appendChild(c);
      });
      sec.appendChild(kc);
    } else if (prefs.kind) prefs.kind = "";
    // FBP: inside the 18 months / free price / month missing, once a title has a window
    var fpn = {};
    FP_CHIPS.forEach(function (k) { fpn[k] = data.titles.filter(function (x) { return fpMatch(x, k); }).length; });
    if (fpn["in"] || fpn.free) {
      var fc = el("div", "chips fp-chips");
      fc.setAttribute("aria-label", t("fp.mode"));
      [""].concat(FP_CHIPS).forEach(function (k) {
        if (k && !fpn[k] && prefs.fp !== k) return;
        var c = button(k ? t("fp.c." + k) + " · " + fpn[k] : t("fp.all"), "chip", function () { prefs.fp = k; savePrefs(); renderList(); });
        c.setAttribute("aria-pressed", prefs.fp === k ? "true" : "false");
        fc.appendChild(c);
      });
      sec.appendChild(fc);
    }
    var ul = el("ul", "rows");
    ul.id = "rows";
    sec.appendChild(ul);
    renderRows();
  }
  var listQ = "";
  function renderRows() {
    var ul = $("rows");
    if (!ul) return;
    dropThumbs();
    ul.textContent = "";
    var rows = C.list(data, { q: listQ, st: prefs.st, kind: prefs.kind }, prefs.sort, LOCALE);
    if (prefs.fp) rows = rows.filter(function (x) { return fpMatch(x, prefs.fp); });
    if (!rows.length) { ul.appendChild(el("li", "empty", t("empty.list"))); return; }
    rows.forEach(function (tt) {
      var li = el("li");
      var b = button("", "trow", function () { openTitle(tt.id); });
      b.dataset.id = tt.id;
      var th = el("span", "thumb");
      coverInto(th, tt);
      var main = el("span", "tmain");
      main.appendChild(el("span", "tname", tt.t));
      var bits = [];
      if (tt.sub) bits.push(tt.sub);
      var who = personList(tt);
      if (who) bits.push(who);
      if (bits.length) main.appendChild(el("span", "tsub", bits.join(" · ")));
      var isbns = tt.fmts.filter(function (f) { return f.isbn; }).map(function (f) { return t("fmt." + f.k) + " " + C.hyphen(f.isbn, data.blocks); });
      if (isbns.length) main.appendChild(el("span", "tsub isbn", isbns.join(" · ")));
      if (C.isMusic(tt)) {
        var mbits = [t("mt." + tt.mt.k), t("trk.n", { n: C.tracksOf(data, tt.id).length })];
        C.editionsOf(data, tt.id).forEach(function (e) { if (e.upc) mbits.push(t("med." + e.k) + " " + e.upc); });
        main.appendChild(el("span", "tsub isbn", mbits.join(" · ")));
      }
      var side = el("span", "tside");
      side.appendChild(el("span", "badge st-" + tt.st, t("st." + tt.st)));
      if (tt.rel) side.appendChild(el("span", "muted", fmtDate(tt.rel)));
      var fw = fpOf(tt);
      if (fw.st === "in") side.appendChild(el("span", "badge fp" + (fw.noMonth ? " gap" : ""), fw.noMonth ? t("fp.b.nm") : t("fp.b.in", { d: fmtDate(fw.until) })));
      var g = C.gaps(tt, data);
      if (g.length && tt.st !== "oop") side.appendChild(el("span", "badge gap", t("gaps.n", { n: g.length })));
      var cb = ctrBadge(tt);
      if (cb) side.appendChild(cb);
      b.appendChild(th);
      b.appendChild(main);
      b.appendChild(side);
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  function newTitleDialog(prefill) {
    var pf = prefill && typeof prefill === "object" ? prefill : {};
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("new.title")));
    // wave M1: a book or a music release (single, EP, album, compilation)
    var kind = select([["book", t("new.book")]].concat(C.MT_KINDS.map(function (x) { return [x, t("new.mus", { k: t("mt." + x) })]; })),
      C.MT_KINDS.indexOf(pf.mt) >= 0 ? pf.mt : "book");
    dlg.appendChild(field(t("new.type"), kind));
    var name = input("text", pf.t || "", { maxlength: "200", required: "" });
    var au = input("text", pf.author || "", { maxlength: "120" });
    dlg.appendChild(field(t("new.name"), name));
    var auF = field(t("new.author"), au);
    dlg.appendChild(auF);
    var rel = input("date", pf.rel || "");
    dlg.appendChild(field(t("f.rel"), rel));
    var pl = input("checkbox", "");
    pl.checked = pf.plan !== false;
    var pll = el("label", "check");
    pll.appendChild(pl);
    pll.appendChild(el("span", "", t("new.plan")));
    dlg.appendChild(pll);
    function onKind() {
      var mus = kind.value !== "book";
      auF.firstChild.textContent = t(mus ? "new.artist" : "new.author");
    }
    kind.addEventListener("change", onKind);
    onKind();
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("new.go"), "btn pri", function () {
      var nm = name.value.trim();
      if (!nm) { name.focus(); return; }
      var id = C.uid(), now = Date.now();
      var row = { id: id, t: nm, st: "idea", ppl: au.value.trim() ? [{ r: "a", n: au.value.trim() }] : [], fmts: [] };
      var mus = kind.value !== "book";
      if (mus) row.mt = { k: kind.value };
      else if (pf.isbn) row.fmts = [{ id: C.uid(), k: "pb", isbn: pf.isbn }];
      if (C.okYmd(rel.value)) {
        row.rel = rel.value;
        if (pl.checked) row.plan = C.makePlan(rel.value, [], C.uid, planOpts(mus));
      }
      dlg.close();
      var next = C.put(data, "titles", row, now);
      if (mus) next = C.put(next, "med", { id: C.uid(), ti: id, k: "dig" }, now);
      commit(next);
      openTitle(id);
    });
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); go.click(); } });
    showDialog(dlg);
    name.focus();
  }

  // ---------- 5. Title editor ----------
  // The form is built once per opening; every change writes the whole
  // title (LWW per title) without rebuilding, so the caret stays put.
  // Adding or removing a person or a format rebuilds the form.
  var edTimer = 0;
  function openTitle(id) {
    if (!C.find(data, "titles", id)) return;
    setView({ name: "title", id: id });
    render();
    $("main").scrollTop = 0;
  }
  function currentTitle() { return C.find(data, "titles", view.id); }
  function writeTitle(patch, rebuild) {
    var tt = currentTitle();
    if (!tt) return;
    var next = Object.assign({}, tt, patch);
    commit(C.put(data, "titles", next, Date.now()), !rebuild);
    if (rebuild) return;
    refreshGaps();
    renderFp();
  }
  // One pending write at a time: typing in another field first writes
  // the pending one (so a quick move from field to field loses nothing);
  // leaving the editor or the page writes it at once.
  var edPending = null, edSrc = null;
  function later(fn, src) {
    if (edPending && edSrc !== src) flushEdits();
    clearTimeout(edTimer);
    edPending = fn; edSrc = src;
    edTimer = setTimeout(flushEdits, 350);
  }
  function flushEdits() {
    clearTimeout(edTimer);
    var fn = edPending;
    edPending = null; edSrc = null;
    if (fn) fn();
  }
  function setView(v) { flushEdits(); view = v; }
  window.addEventListener("pagehide", flushEdits);
  document.addEventListener("visibilitychange", function () { if (document.hidden) flushEdits(); });

  function renderEditor() {
    var sec = $("view-title");
    sec.textContent = "";
    dropThumbs();
    var tt = currentTitle();
    if (!tt) { view = { name: "list", id: "" }; render(); return; }
    var head = el("div", "ed-head");
    head.appendChild(button("← " + t("btn.back"), "btn", function () { setView({ name: "list", id: "" }); render(); }));
    var h = el("h2", "", tt.t);
    h.id = "ed-h";
    head.appendChild(h);
    head.appendChild(button(t("btn.del"), "btn danger", function () { deleteTitle(tt); }));
    sec.appendChild(head);
    var gp = el("p", "gaps");
    gp.id = "ed-gaps";
    sec.appendChild(gp);

    var music = C.isMusic(tt);
    // The book (or the release's main fields)
    var s1 = el("section", "sec");
    s1.appendChild(el("h3", "", t(music ? "sec.mainMus" : "sec.main")));
    var g1 = el("div", "grid");
    function textField(key, label, max, wide) {
      var i = input("text", tt[key], { maxlength: String(max) });
      i.addEventListener("input", function () {
        later(function () {
          var p = {};
          p[key] = i.value;
          if (key === "t" && !i.value.trim()) return;
          if (key === "t") $("ed-h").textContent = i.value;
          writeTitle(p);
        }, i);
      });
      var f = field(label, i);
      if (wide) f.classList.add("wide");
      g1.appendChild(f);
      return i;
    }
    textField("t", t("f.t"), 200, true);
    textField("sub", t("f.sub"), 200, true);
    textField("ser", t("f.ser"), 120);
    textField("sn", t("f.sn"), 12);
    var st = select(C.STATUS.map(function (s) { return [s, t("st." + s)]; }), tt.st);
    st.addEventListener("change", function () { writeTitle({ st: st.value }); });
    g1.appendChild(field(t("f.st"), st));
    var rel = input("date", tt.rel);
    rel.addEventListener("change", function () { if (!rel.value || C.okYmd(rel.value)) { writeTitle({ rel: rel.value }); renderPlan(); renderFp(); } });
    g1.appendChild(field(t("f.rel"), rel));
    // Πίνακας proposal 15 (BR-TODAY-73): the print run (copies), shown on
    // the Dashboard beside the pre-orders
    if (!music) {
      var runIn = input("number", tt.run ? String(tt.run) : "", { min: "0", max: "1000000", step: "1", inputmode: "numeric" });
      runIn.addEventListener("change", function () {
        var n = Math.round(Number(runIn.value));
        writeTitle({ run: isFinite(n) && n > 0 && n <= 1000000 ? n : 0 });
      });
      g1.appendChild(field(t("f.run"), runIn));
      // FBP: how the fixed book price window is counted, or that it does not apply
      var fpm = select([["", t("fp.m.")], ["y", t("fp.m.y")], ["issn", t("fp.m.issn")], ["free", t("fp.m.free")]], tt.fpx || (tt.relp === "y" ? "y" : ""));
      fpm.addEventListener("change", function () {
        var v = fpm.value;
        writeTitle({ relp: v === "y" ? "y" : undefined, fpx: v === "issn" || v === "free" ? v : undefined });
        renderFp();
      });
      g1.appendChild(field(t("fp.mode"), fpm));
      var fpLine = el("p", "fp-line muted small wide");
      fpLine.id = "ed-fp";
      g1.appendChild(fpLine);
    }
    textField("lang", t("f.lang"), 40);
    s1.appendChild(g1);
    sec.appendChild(s1);
    renderFp();

    // Music release (wave M1): type, label, ℗ and ©, tracks, editions
    if (music) {
      sec.appendChild(releaseSection(tt));
      sec.appendChild(tracksSection(tt));
      sec.appendChild(editionsSection(tt));
    }

    // Release plan (wave P4; a music release's own steps since M3)
    var sp = el("section", "sec plan");
    sp.id = "ed-plan";
    sec.appendChild(sp);
    renderPlan();

    // Royalty terms (wave P6)
    var sr = el("section", "sec roy");
    sr.id = "ed-roy";
    sec.appendChild(sr);
    renderTerms();

    // Contracts (CRM 1.10, CTR-ALL): their end days, read from CRM
    var sx = el("section", "sec ctr");
    sx.id = "ed-ctr";
    sec.appendChild(sx);
    renderCtrSec();

    // Cost & result (wave P15)
    var sk = el("section", "sec cost");
    sk.id = "ed-cost";
    sec.appendChild(sk);
    renderCostSec();

    // Review copies (wave P8)
    var sc = el("section", "sec rc");
    sc.id = "ed-rc";
    sec.appendChild(sc);
    renderRc();

    // People
    var s2 = el("section", "sec");
    var h2 = el("h3", "", t("sec.ppl"));
    s2.appendChild(h2);
    function pplFromDom() {
      return [].map.call(s2.querySelectorAll(".person"), function (row) {
        return { r: row.querySelector("select").value, n: row.querySelector("input").value, crm: row.dataset.crm || undefined };
      }).filter(function (p) { return p.n.trim(); });
    }
    if (!tt.ppl.length) s2.appendChild(el("p", "muted", t("ppl.none")));
    tt.ppl.forEach(function (p, i) {
      var row = el("div", "person");
      if (p.crm) row.dataset.crm = p.crm;
      var r = select(C.ROLES.map(function (x) { return [x, roleName(x, music)]; }), p.r);
      r.setAttribute("aria-label", t("ppl.role"));
      var n = input("text", p.n, { maxlength: "120", "aria-label": t("ppl.name") });
      var del = button("✕", "icon-btn", function () {
        var list = tt.ppl.slice();
        list.splice(i, 1);
        writeTitle({ ppl: list }, true);
      });
      del.setAttribute("aria-label", t("btn.remove"));
      r.addEventListener("change", function () { writeTitle({ ppl: pplFromDom() }); });
      n.addEventListener("input", function () { later(function () { writeTitle({ ppl: pplFromDom() }); }, n); });
      row.appendChild(r);
      row.appendChild(n);
      row.appendChild(del);
      s2.appendChild(row);
    });
    if (tt.ppl.length < C.MAX_PPL) s2.appendChild(button(t("ppl.add"), "btn small", function () { addPersonDialog(); }));
    sec.appendChild(s2);

    // Formats (books only: a release has editions)
    var s3 = el("section", "sec");
    if (music) s3.hidden = true;
    s3.appendChild(el("h3", "", t("sec.fmts")));
    if (!tt.fmts.length) s3.appendChild(el("p", "muted", t("fmt.none")));
    tt.fmts.forEach(function (f) { s3.appendChild(formatBox(tt, f)); });
    if (tt.fmts.length < C.MAX_FMTS) {
      s3.appendChild(button(t("fmt.add"), "btn small", function () {
        var kinds = tt.fmts.map(function (x) { return x.k; });
        var k = ["pb", "eb", "ab", "hb", "ot"].filter(function (x) { return kinds.indexOf(x) < 0; })[0] || "ot";
        writeTitle({ fmts: tt.fmts.concat([{ id: C.uid(), k: k }]) }, true);
      }));
    }
    sec.appendChild(s3);

    // Texts
    var s4 = el("section", "sec");
    s4.appendChild(el("h3", "", t("sec.texts")));
    [["blurb", 4000, "textarea"], ["bio", 3000, "textarea"], ["kw", 400, "text"], ["notes", 4000, "textarea"]].forEach(function (d) {
      var i = input(d[2], tt[d[0]], { maxlength: String(d[1]) });
      i.addEventListener("input", function () { later(function () { var p = {}; p[d[0]] = i.value; writeTitle(p); }, i); });
      s4.appendChild(field(t("f." + d[0]), i));
    });
    sec.appendChild(s4);

    // Cover
    var s5 = el("section", "sec");
    s5.appendChild(el("h3", "", t("sec.cover")));
    s5.appendChild(coverBox(tt));
    sec.appendChild(s5);

    // To other apps (wave P2); for a release with wave M3
    if (!music) sec.appendChild(sendBox(tt));
    refreshGaps();
  }
  // FBP: the title's window under its release fields, and each format's lowest price
  function renderFp() {
    var box = $("ed-fp"), tt = currentTitle();
    if (!box || !tt) return;
    var w = fpOf(tt), parts = [];
    if (w.st === "in") parts.push(t("fp.in", { d: fmtDate(w.until) }));
    else if (w.st === "free") parts.push(t("fp.free", { d: fmtDate(w.free) }));
    else if (w.st === "exempt") parts.push(t("fp.exempt"));
    if (w.st === "in" && w.noMonth) parts.push(t("fp.noMonth"));
    box.textContent = parts.join(" ");
    box.hidden = !parts.length;
    box.className = "fp-line small wide" + (w.st === "in" ? " fp-in" : " muted");
    [].forEach.call(document.querySelectorAll(".fp-floor[data-fmt]"), function (p) { fpFloorInto(p, tt, p.dataset.fmt); });
  }
  function fpFloorInto(p, tt, fid) {
    var w = fpOf(tt), f = tt.fmts.filter(function (x) { return x.id === fid; })[0];
    var on = w.st === "in" && f && f.price > 0;
    p.hidden = !on;
    p.textContent = on ? t("fp.floor", { d: fmtDate(w.until), p: money(C.fpFloor(f.price)) }) : "";
  }
  function refreshGaps() {
    var gp = $("ed-gaps"), tt = currentTitle();
    if (!gp || !tt) return;
    var g = C.gaps(tt, data);
    gp.className = "gaps" + (g.length ? "" : " none");
    gp.textContent = g.length ? t("gaps", { list: g.map(function (k) { return t("gap." + k); }).join(", ") }) : t("gaps.none");
  }
  function addPersonDialog(pre) {
    var tt = currentTitle();
    if (!tt) return;
    pre = pre || {};
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("ppl.add").replace(/^\+\s*/, "")));
    var r = select(C.ROLES.map(function (x) { return [x, roleName(x, C.isMusic(tt))]; }), pre.r || (tt.ppl.some(function (p) { return p.r === "a"; }) ? "t" : "a"));
    var n = input("text", pre.n || "", { maxlength: "120" });
    dlg.appendChild(field(t("ppl.role"), r));
    dlg.appendChild(field(t("ppl.name"), n));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("btn.add"), "btn pri", function () {
      if (!n.value.trim()) { n.focus(); return; }
      dlg.close();
      writeTitle({ ppl: tt.ppl.concat([{ r: r.value, n: n.value.trim() }]) }, true);
    });
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); go.click(); } });
    showDialog(dlg);
    n.focus();
  }

  function isbnHint(hint, raw, tt, f) {
    hint.className = "hint";
    hint.textContent = "";
    var v = raw.trim();
    if (!v) return;
    var p = C.parseIsbn(v);
    if (!p.ok) { hint.className = "hint bad"; hint.textContent = t("isbn." + p.why); return; }
    var uses = (C.used(data)[p.isbn] || []).filter(function (u) { return !(u.title === tt.id && u.fmt === f.id); });
    if (uses.length) {
      hint.className = "hint bad";
      hint.textContent = t("isbn.clash", { list: uses.map(useLabel).join(", ") });
      return;
    }
    var ten = C.isbn10(p.isbn);
    hint.className = "hint good";
    hint.textContent = ten ? t("isbn.ok", { ten: ten }) : t("isbn.ok13");
  }
  function useLabel(u) {
    if (u.x) return t("isbn.elsewhere");
    var tt = C.find(data, "titles", u.title);
    var f = tt && tt.fmts.filter(function (x) { return x.id === u.fmt; })[0];
    return (tt ? tt.t : "?") + (f ? " (" + t("fmt." + f.k) + ")" : "");
  }

  function formatBox(tt, f) {
    var box = el("div", "fmt");
    function fmtsWith(patch) {
      var cur = currentTitle();
      return cur.fmts.map(function (x) { return x.id === f.id ? Object.assign({}, x, patch) : x; });
    }
    var head = el("div", "fmt-head");
    var k = select(C.FMT_KINDS.map(function (x) { return [x, t("fmt." + x)]; }), f.k);
    k.setAttribute("aria-label", t("fmt.kind"));
    k.addEventListener("change", function () { writeTitle({ fmts: fmtsWith({ k: k.value }) }, true); });
    head.appendChild(k);
    var bc = button(t("fmt.barcode"), "btn small", function () { barcodeDialog(currentTitle(), f.id); });
    bc.disabled = !f.isbn;
    head.appendChild(bc);
    if (f.k === "pb" || f.k === "hb") head.appendChild(button(t("fmt.cover"), "btn small", function () { coverInLayout(currentTitle(), f.id); }));
    // the e-book: its EPUB from the Layout document of this title (LY-EPUB)
    if (f.k === "eb") head.appendChild(button(t("fmt.epub"), "btn small", function () {
      flushEdits();
      try { window.parent.__orosOpenAt("layout", { epub: { title: (currentTitle() || tt).id, fmt: f.id } }); }
      catch (e) { toast(t("cov.noLayout")); }
    }));
    head.appendChild(button(t("fmt.del"), "btn small danger", function () {
      writeTitle({ fmts: currentTitle().fmts.filter(function (x) { return x.id !== f.id; }) }, true);
    }));
    box.appendChild(head);
    var ep = f.k === "eb" ? (tt.eps || []).filter(function (x) { return x.f === f.id; })[0] : null;
    if (ep) {
      var er = el("p", "muted ep-ready");
      er.appendChild(document.createTextNode(t("fmt.epubReady", { d: fmtDate(ep.d) })));
      if (ep.p) er.appendChild(button(t("fmt.epubOpen"), "btn small", function () {
        try { window.parent.__orosOpenAt("library", { preview: { path: ep.p } }); }
        catch (e) { toast(t("cov.noLayout")); }
      }));
      box.appendChild(er);
    }

    var grid = el("div", "grid");
    // ISBN with "next free"
    var isbnIn = input("text", f.isbn ? C.hyphen(f.isbn, data.blocks) : "", { inputmode: "numeric", maxlength: "20", autocomplete: "off", spellcheck: "false" });
    var hint = el("span", "hint");
    var row = el("span", "inrow");
    row.appendChild(isbnIn);
    var nx = button(t("fmt.next"), "btn small", function () {
      giveNextFree(function (isbn) {
        isbnIn.value = C.hyphen(isbn, data.blocks);
        isbnHint(hint, isbnIn.value, currentTitle(), f);
        writeTitle({ fmts: fmtsWith({ isbn: isbn }) });
        bc.disabled = false;
      });
    });
    row.appendChild(nx);
    function onIsbn() {
      isbnHint(hint, isbnIn.value, currentTitle(), f);
      var p = C.parseIsbn(isbnIn.value);
      var v = isbnIn.value.trim() ? (p.ok ? p.isbn : null) : "";
      bc.disabled = !v;
      if (v === null) return;      // keep the old number until the new one is valid
      writeTitle({ fmts: fmtsWith({ isbn: v }) });
    }
    isbnIn.addEventListener("input", function () { later(onIsbn, isbnIn); });
    isbnIn.addEventListener("blur", function () {
      var p = C.parseIsbn(isbnIn.value);
      if (p.ok) isbnIn.value = C.hyphen(p.isbn, data.blocks);
    });
    var fi = field(t("fmt.isbn"), row, hint);
    fi.classList.add("wide");
    grid.appendChild(fi);
    isbnHint(hint, isbnIn.value, tt, f);

    function numField(key, label, step, max) {
      var i = input("number", f[key] || "", { min: "0", max: String(max), step: step, inputmode: "decimal" });
      i.addEventListener("input", function () {
        later(function () { var p = {}; p[key] = i.value === "" ? 0 : C.num(i.value, 0, max, step === "0.01" ? 2 : step === "0.1" ? 1 : 0); writeTitle({ fmts: fmtsWith(p) }); }, i);
      });
      grid.appendChild(field(label, i));
    }
    function txtField(key, label, max) {
      var i = input("text", f[key], { maxlength: String(max) });
      i.addEventListener("input", function () { later(function () { var p = {}; p[key] = i.value; writeTitle({ fmts: fmtsWith(p) }); }, i); });
      grid.appendChild(field(label, i));
    }
    numField("price", t("fmt.price", { cur: data.set.cur }), "0.01", 1e6);
    if (!C.isMusic(tt)) {
      var flo = el("p", "fp-floor muted small");
      flo.dataset.fmt = f.id;
      grid.appendChild(flo);
      fpFloorInto(flo, tt, f.id);
    }
    if (f.k === "pb" || f.k === "hb" || f.k === "ot") {
      numField("pages", t("fmt.pages"), "1", 100000);
      numField("w", t("fmt.w"), "0.1", 2000);
      numField("h", t("fmt.h"), "0.1", 2000);
      numField("sp", t("fmt.sp"), "0.1", 500);
      numField("sht", t("fmt.sht"), "0.001", 1);       // LY-COVER (Γ8): the cover's spine = pages / 2 × this
      numField("wt", t("fmt.wt"), "1", 100000);
      txtField("bind", t("fmt.bind"), 60);
      txtField("paper", t("fmt.paper"), 80);
    }
    if (f.k === "eb") numField("pages", t("fmt.pages"), "1", 100000);
    if (f.k === "ab") numField("dur", t("fmt.dur"), "1", 100000);
    txtField("note", t("fmt.note"), 200);
    box.appendChild(grid);
    return box;
  }

  // ---------- 5b. Music release (wave M1) ----------
  // A title with mt: the release fields, its tracks (rows of the trk
  // list) and editions (med), each written on its own (LWW per row).
  var DISTS = ["DistroKid", "CD Baby", "TuneCore", "Amuse", "RouteNote", "Ditto Music", "LANDR", "UnitedMasters", "Believe", "AWAL", "Symphonic", "Bandcamp"];
  var trkOpen = {};
  function roleName(x, music) { return music && x === "a" ? t("role.mus.a") : t("role." + x); }
  function parseDur(s) {
    var v = String(s || "").trim();
    if (!v) return 0;
    var m = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/.exec(v);
    if (m) return +m[3] < 60 ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : -1;
    return /^\d{1,5}$/.test(v) ? +v : -1;
  }
  function fmtDur(sec) {
    if (!(sec > 0)) return "";
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function pickDialog(title, items, done) {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", title));
    items.forEach(function (x) {
      var b = button(x.label, "btn pick", function () { dlg.close(); done(x.v); });
      dlg.appendChild(b);
    });
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }
  function codeUseLabel(u) {
    if (u.x) return t("isbn.elsewhere");
    var tt = C.find(data, "titles", u.title);
    var name = tt ? tt.t : "?";
    if (u.trk) { var r = C.find(data, "trk", u.trk); return name + (r ? " · " + r.no + ". " + r.t : ""); }
    var e = C.find(data, "med", u.med);
    return name + (e ? " (" + t("med." + e.k) + ")" : "");
  }
  function isrcHint(hint, raw, trkId) {
    hint.className = "hint";
    hint.textContent = "";
    var v = raw.trim();
    if (!v) return;
    var p = C.parseIsrc(v);
    if (!p.ok) { hint.className = "hint bad"; hint.textContent = t("isrc." + p.why); return; }
    var uses = (C.usedCodes(data)[p.isrc] || []).filter(function (u) { return u.trk !== trkId; });
    if (uses.length) { hint.className = "hint bad"; hint.textContent = t("code.clash", { list: uses.map(codeUseLabel).join(", ") }); return; }
    hint.className = "hint good";
    hint.textContent = t("isrc.ok");
  }
  function upcHint(hint, raw, medId) {
    hint.className = "hint";
    hint.textContent = "";
    var v = raw.trim();
    if (!v) return;
    var p = C.parseUpc(v);
    if (!p.ok) { hint.className = "hint bad"; hint.textContent = t("upc." + p.why); return; }
    var uses = (C.usedCodes(data)[C.upcKey(p.upc)] || []).filter(function (u) { return u.med !== medId; });
    if (uses.length) { hint.className = "hint bad"; hint.textContent = t("code.clash", { list: uses.map(codeUseLabel).join(", ") }); return; }
    hint.className = "hint good";
    hint.textContent = t("upc.ok", { kind: p.upc.length === 12 ? "UPC-A" : "EAN-13" });
  }
  function thisYear() { return +todayYmd().slice(0, 4); }
  function giveNextIsrc(done) {
    if (!data.isrcb.length) { toast(t("isrc.noPrefix")); return; }
    var y = thisYear();
    var open = data.isrcb.map(function (b) { return { b: b, n: C.nextIsrc(data, b.id, y) }; }).filter(function (x) { return x.n; });
    if (!open.length) { toast(t("isrc.full")); return; }
    if (open.length === 1) { done(open[0].n); return; }
    pickDialog(t("code.pick"), open.map(function (x) { return { v: x.n, label: x.b.p + (x.b.note ? " · " + x.b.note : "") + " → " + C.fmtIsrc(x.n) }; }), done);
  }
  function giveNextUpc(done) {
    if (!data.upcb.length) { toast(t("upc.noPrefix")); return; }
    var open = data.upcb.map(function (b) { return { b: b, n: C.nextUpc(data, b.id) }; }).filter(function (x) { return x.n; });
    if (!open.length) { toast(t("upc.full")); return; }
    if (open.length === 1) { done(open[0].n); return; }
    pickDialog(t("code.pick"), open.map(function (x) { return { v: x.n, label: x.b.p + (x.b.note ? " · " + x.b.note : "") + " → " + x.n }; }), done);
  }
  function writeRow(list, id, patch) {
    var r = C.find(data, list, id);
    if (!r) return;
    commit(C.put(data, list, Object.assign({}, r, patch), Date.now()), true);
    refreshGaps();
  }

  function releaseSection(tt) {
    var s = el("section", "sec");
    s.appendChild(el("h3", "", t("sec.rel")));
    var g = el("div", "grid");
    function mtWith(patch) { return Object.assign({}, currentTitle().mt, patch); }
    var k = select(C.MT_KINDS.map(function (x) { return [x, t("mt." + x)]; }), tt.mt.k);
    k.addEventListener("change", function () { writeTitle({ mt: mtWith({ k: k.value }) }); });
    g.appendChild(field(t("f.mtk"), k));
    [["lbl", 120], ["gen", 60], ["pl", 200], ["cl", 200]].forEach(function (d) {
      var i = input("text", tt.mt[d[0]] || "", { maxlength: String(d[1]) });
      i.addEventListener("input", function () { later(function () { var p = {}; p[d[0]] = i.value; writeTitle({ mt: mtWith(p) }); }, i); });
      var f = field(t("f." + d[0]), i);
      if (d[0] === "pl" || d[0] === "cl") f.classList.add("wide");
      g.appendChild(f);
    });
    s.appendChild(g);
    // Wave M3: the release kit in Atelier (store cover 3000 × 3000, post, story, banner)
    var acts = el("div", "send-row");
    acts.appendChild(button("🎨 " + t("kit.btn"), "btn small", function () {
      flushEdits();
      var x = currentTitle();
      if (!x) return;
      var ed = C.editionsOf(data, x.id).filter(function (y) { return y.price > 0; })[0];
      openAt("atelier", { releaseKit: { music: true, title: x.t, sub: x.sub, author: C.authors(x).join(", "),
        line: x.rel && x.rel > todayYmd() ? t("kit.lineMus", { d: fmtDate(x.rel) }) : t("kit.lineNow"),
        price: ed ? money(ed.price) : "", imprint: x.mt.lbl || data.set.imp, img: C.coverPath(x.cov) || "" } });
    }));
    s.appendChild(acts);
    return s;
  }

  function tracksSection(tt) {
    var s = el("section", "sec trks");
    s.id = "ed-trk";
    var list = C.tracksOf(data, tt.id);
    var hd = el("h3", "", t("sec.trk"));
    s.appendChild(hd);
    var total = C.runTime(data, tt.id);
    if (list.length) s.appendChild(el("p", "muted small", t("trk.total", { n: list.length, time: fmtDur(total) || "—" })));
    else s.appendChild(el("p", "muted", t("trk.none")));
    var ids = list.map(function (r) { return r.id; });
    function move(id, by) {
      var i = ids.indexOf(id), j = i + by;
      if (i < 0 || j < 0 || j >= ids.length) return;
      var next = ids.slice();
      next[i] = ids[j];
      next[j] = id;
      commit(C.orderTracks(data, tt.id, next, Date.now()));
    }
    list.forEach(function (r, idx) { s.appendChild(trackBox(tt, r, idx, list.length, move)); });
    if (list.length < C.MAX_TRK_PER) s.appendChild(button(t("trk.add"), "btn small", function () { addTracksDialog(tt); }));
    return s;
  }
  function trackSummary(r) {
    var bits = [(r.disc > 1 ? r.disc + "-" : "") + r.no + ". " + r.t + (r.ver ? " (" + r.ver + ")" : "")];
    if (r.dur) bits.push(fmtDur(r.dur));
    bits.push(r.isrc ? C.fmtIsrc(r.isrc) : t("trk.noIsrc"));
    return bits.join(" · ");
  }
  function trackBox(tt, r, idx, count, move) {
    var box = el("details", "fmt trk");
    box.open = !!trkOpen[r.id];
    box.addEventListener("toggle", function () { if (box.open) trkOpen[r.id] = 1; else delete trkOpen[r.id]; });
    var sum = el("summary", "", trackSummary(r));
    box.appendChild(sum);
    function cur() { return C.find(data, "trk", r.id) || r; }
    function wr(patch) { writeRow("trk", r.id, patch); sum.textContent = trackSummary(cur()); }
    var head = el("div", "fmt-head");
    var up = button("↑", "btn small", function () { move(r.id, -1); });
    up.setAttribute("aria-label", t("trk.up"));
    up.disabled = idx === 0;
    var dn = button("↓", "btn small", function () { move(r.id, 1); });
    dn.setAttribute("aria-label", t("trk.down"));
    dn.disabled = idx === count - 1;
    head.appendChild(up);
    head.appendChild(dn);
    // Wave M3: the track's lyrics in Lyric Sync (its song by ISRC, else made with it)
    head.appendChild(button("🎤 " + t("trk.lyr"), "btn small", function () {
      flushEdits();
      var c = cur(), rt = currentTitle();
      openAt("lyricsync", { track: { title: c.t, artist: c.art || C.authors(rt).join(", "), isrc: c.isrc, lang: c.lang || rt.lang || "" } });
    }));
    // the recording in Music (its search, where the master or the released song is found)
    head.appendChild(button("🎧 " + t("trk.music"), "btn small", function () {
      flushEdits();
      var c = cur(), rt = currentTitle();
      openAt("music", { findSong: { q: [c.t, c.art || C.authors(rt)[0] || ""].join(" ").trim() } });
    }));
    head.appendChild(button(t("trk.del"), "btn small danger", function () {
      var keep = JSON.parse(JSON.stringify(cur()));
      commit(C.remove(data, "trk", r.id, Date.now()));
      toast(t("trk.removed"), t("btn.undo"), function () { commit(C.put(data, "trk", keep, Date.now())); });
    }));
    box.appendChild(head);
    var g = el("div", "grid");
    function txt(key, label, max, wide) {
      var i = input("text", r[key], { maxlength: String(max) });
      i.addEventListener("input", function () {
        later(function () { if (key === "t" && !i.value.trim()) return; var p = {}; p[key] = i.value; wr(p); }, i);
      });
      var f = field(label, i);
      if (wide) f.classList.add("wide");
      g.appendChild(f);
    }
    txt("t", t("trk.t"), 200, true);
    txt("ver", t("trk.ver"), 120);
    txt("art", t("trk.art"), 200);
    var isrcIn = input("text", r.isrc ? C.fmtIsrc(r.isrc) : "", { maxlength: "20", autocomplete: "off", spellcheck: "false", autocapitalize: "characters" });
    var hint = el("span", "hint");
    var row = el("span", "inrow");
    row.appendChild(isrcIn);
    row.appendChild(button(t("code.next"), "btn small", function () {
      giveNextIsrc(function (c) { isrcIn.value = C.fmtIsrc(c); isrcHint(hint, isrcIn.value, r.id); wr({ isrc: c }); });
    }));
    function onIsrc() {
      isrcHint(hint, isrcIn.value, r.id);
      var p = C.parseIsrc(isrcIn.value);
      var v = isrcIn.value.trim() ? (p.ok ? p.isrc : null) : "";
      if (v !== null) wr({ isrc: v });
    }
    isrcIn.addEventListener("input", function () { later(onIsrc, isrcIn); });
    isrcIn.addEventListener("blur", function () { var p = C.parseIsrc(isrcIn.value); if (p.ok) isrcIn.value = C.fmtIsrc(p.isrc); });
    var fi = field(t("trk.isrc"), row, hint);
    fi.classList.add("wide");
    g.appendChild(fi);
    isrcHint(hint, isrcIn.value, r.id);
    var durIn = input("text", fmtDur(r.dur), { maxlength: "8", inputmode: "numeric", placeholder: "3:45", autocomplete: "off" });
    var dh = el("span", "hint");
    durIn.addEventListener("input", function () {
      later(function () {
        var v = parseDur(durIn.value);
        dh.className = v < 0 ? "hint bad" : "hint";
        dh.textContent = v < 0 ? t("trk.durBad") : "";
        if (v >= 0) wr({ dur: v });
      }, durIn);
    });
    g.appendChild(field(t("trk.dur"), durIn, dh));
    txt("lang", t("trk.lang"), 40);
    var ex = input("checkbox", "");
    ex.checked = r.ex === 1;
    ex.addEventListener("change", function () { wr({ ex: ex.checked ? 1 : 0 }); });
    var exl = el("label", "check");
    exl.appendChild(ex);
    exl.appendChild(el("span", "", t("trk.ex")));
    g.appendChild(exl);
    box.appendChild(g);
    box.appendChild(creditsBox(tt, r));          // wave M2
    return box;
  }
  // ---------- 5c. Credits and splits (wave M2) ----------
  // Per track: credits, songwriting shares (with society and IPI) and
  // master shares. Typing writes after a pause (no rebuild); adding or
  // removing a row writes at once and redraws the editor.
  var SOCIETIES = ["AEPI", "Autodia", "EDEM", "GEA", "ASCAP", "BMI", "SESAC", "PRS for Music", "GEMA", "SACEM", "SIAE", "SGAE", "SOCAN",
                   "APRA AMCOS", "STIM", "KODA", "TONO", "Teosto", "SUISA", "AKM", "BUMA/STEMRA", "SABAM", "ZAiKS", "JASRAC"];
  function crmPartners() {
    var K = window.OrosCrmCore, d = crmData();
    if (!K || !d) return [];
    return (d.cust || []).map(function (c) { return { id: c.id, n: K.custName ? K.custName(c) : (c.name || "") }; }).filter(function (x) { return x.n; });
  }
  // a typed name that is exactly one CRM partner's name links to it
  function crmIdFor(name, list) {
    var f = C.fold(String(name || "").trim()), hit = list.filter(function (x) { return C.fold(x.n) === f; });
    return hit.length === 1 ? hit[0].id : "";
  }
  function datalist(id, values) {
    var dl = $(id);
    if (!dl) { dl = el("datalist"); dl.id = id; document.body.appendChild(dl); }
    dl.textContent = "";
    values.forEach(function (v) { var o = el("option"); o.value = v; dl.appendChild(o); });
  }
  function rowsEditor(box, title, rows, cols, max, save, extra) {
    var sec = el("div", "subsec");
    sec.appendChild(el("h4", "", title));
    var arr = JSON.parse(JSON.stringify(rows || []));
    var sumEl = extra && extra.sum ? el("p", "hint") : null;
    function showSum() {
      if (!sumEl) return;
      var st = C.shareState(arr.filter(function (x) { return String(x.n || "").trim(); }).map(function (x) { return { pct: C.num(x.pct, 0, 100, 2) }; }));
      var s = C.shareSum(arr.map(function (x) { return { pct: C.num(x.pct, 0, 100, 2) }; }));
      sumEl.className = st ? "hint bad" : "hint good";
      sumEl.textContent = arr.length ? t(st ? "sh.sumBad" : "sh.sumOk", { s: String(s).replace(".", LANG === "en" ? "." : ",") }) : "";
    }
    if (!arr.length) sec.appendChild(el("p", "muted small", extra && extra.none ? extra.none : ""));
    arr.forEach(function (r, i) {
      var row = el("div", "person share");
      cols.forEach(function (col) {
        var inp;
        if (col.opts) {
          inp = select(col.opts, r[col.k] || col.opts[0][0]);
          inp.addEventListener("change", function () { arr[i][col.k] = inp.value; save(arr, true); });
        } else {
          inp = input(col.type || "text", r[col.k] == null ? "" : r[col.k], Object.assign({ maxlength: String(col.max || 120), "aria-label": col.label, placeholder: col.ph || col.label }, col.attrs || {}));
          inp.addEventListener("input", function () { arr[i][col.k] = inp.value; showSum(); later(function () { save(arr, false); }, inp); });
        }
        if (col.cls) inp.classList.add(col.cls);
        row.appendChild(inp);
      });
      var del = button("✕", "icon-btn", function () { arr.splice(i, 1); save(arr, true); });
      del.setAttribute("aria-label", t("btn.remove"));
      row.appendChild(del);
      sec.appendChild(row);
    });
    if (sumEl) { showSum(); sec.appendChild(sumEl); }
    if (arr.length < max) sec.appendChild(button(extra.add, "btn small", function () { arr.push(extra.blank()); save(arr, true); }));
    box.appendChild(sec);
  }
  function creditsBox(tt, r) {
    var box = el("div", "credits");
    var partners = crmPartners();
    datalist("pub-crm", partners.map(function (x) { return x.n; }));
    datalist("pub-socs", SOCIETIES);
    function cur() { return C.find(data, "trk", r.id) || r; }
    function linked(list) {
      return list.filter(function (x) { return String(x.n || "").trim(); }).map(function (x) {
        var o = Object.assign({}, x), id = crmIdFor(x.n, partners);
        if (id) o.crm = id; else delete o.crm;
        return o;
      });
    }
    function saver(key, conv) {
      return function (arr, rebuild) {
        var p = {};
        p[key] = linked(arr).map(conv);
        if (rebuild) {
          // rows without a name yet stay on screen until typed: keep them in the redraw
          pendingRows[r.id + key] = arr;
          commit(C.put(data, "trk", Object.assign({}, cur(), p), Date.now()));
        } else writeRow("trk", r.id, p);
      };
    }
    var pr = pendingRows;
    function rowsOf(key) { var x = pr[r.id + key]; delete pr[r.id + key]; return x || r[key] || []; }
    rowsEditor(box, t("sec.cr"), rowsOf("cr"), [
      { k: "r", opts: C.CR_ROLES.map(function (x) { return [x, t("cr." + x)]; }) },
      { k: "n", label: t("ppl.name"), attrs: { list: "pub-crm", autocomplete: "off" } },
      { k: "ins", label: t("cr.ins"), max: 60, cls: "narrow" }
    ], C.MAX_CR, saver("cr", function (x) { return { r: x.r || "o", n: x.n, ins: x.ins, crm: x.crm }; }),
      { add: t("cr.add"), none: t("cr.none"), blank: function () { return { r: C.isMusic(currentTitle()) && !(cur().cr || []).length ? "art" : "comp", n: "" }; } });
    rowsEditor(box, t("sec.sw"), rowsOf("sw"), [
      { k: "n", label: t("ppl.name"), attrs: { list: "pub-crm", autocomplete: "off" } },
      { k: "pct", label: "%", type: "number", attrs: { min: "0", max: "100", step: "0.01", inputmode: "decimal" }, cls: "pct" },
      { k: "soc", label: t("sw.soc"), max: 60, attrs: { list: "pub-socs", autocomplete: "off" }, cls: "narrow" },
      { k: "ipi", label: "IPI", max: 11, attrs: { inputmode: "numeric" }, cls: "narrow" }
    ], C.MAX_SH, saver("sw", function (x) { return { n: x.n, pct: C.num(x.pct, 0, 100, 2), soc: x.soc, ipi: x.ipi, crm: x.crm }; }),
      { add: t("sw.add"), none: t("sw.none"), sum: true, blank: function () { return { n: "", pct: "" }; } });
    rowsEditor(box, t("sec.sm"), rowsOf("sm"), [
      { k: "n", label: t("ppl.name"), attrs: { list: "pub-crm", autocomplete: "off" } },
      { k: "pct", label: "%", type: "number", attrs: { min: "0", max: "100", step: "0.01", inputmode: "decimal" }, cls: "pct" }
    ], C.MAX_SH, saver("sm", function (x) { return { n: x.n, pct: C.num(x.pct, 0, 100, 2), crm: x.crm }; }),
      { add: t("sm.add"), none: t("sm.none"), sum: true, blank: function () { return { n: "", pct: "" }; } });
    var acts = el("div", "fmt-head");
    acts.appendChild(button(t("ss.btn"), "btn small", function () { flushEdits(); splitSheetToWriter(r.id); }));
    acts.appendChild(button(t("cr.all"), "btn small", function () { flushEdits(); copyCreditsToAll(r.id); }));
    box.appendChild(acts);
    return box;
  }
  var pendingRows = {};
  function splitSheetToWriter(trkId) {
    var tt = currentTitle(), r = C.find(data, "trk", trkId);
    if (!tt || !r) return;
    var S = {}, roles = {};
    ["head", "release", "version", "date", "writers", "masters", "credits", "sum", "agree", "sign", "doc"].forEach(function (k) { S[k] = t("ss." + k); });
    C.CR_ROLES.forEach(function (k) { roles[k] = t("cr." + k); });
    var doc = C.splitSheet(tt, r, S, roles, { date: fmtDate(todayYmd()), comma: LANG !== "en" });
    openAt("writer", { newDoc: { title: doc.title.slice(0, 120), text: doc.text } });
  }
  function copyCreditsToAll(trkId) {
    var tt = currentTitle(), r = C.find(data, "trk", trkId);
    if (!tt || !r) return;
    var others = C.tracksOf(data, tt.id).filter(function (x) { return x.id !== r.id; });
    if (!others.length) { toast(t("cr.allNone")); return; }
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("cr.all")));
    dlg.appendChild(el("p", "", t("cr.allAsk", { n: others.length, t: r.t })));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("cr.allGo"), "btn pri", function () {
      dlg.close();
      var keep = JSON.parse(JSON.stringify(others)), now = Date.now(), d = data;
      others.forEach(function (x) {
        var n = Object.assign({}, x);
        ["cr", "sw", "sm"].forEach(function (k) { if (r[k]) n[k] = JSON.parse(JSON.stringify(r[k])); else delete n[k]; });
        d = C.put(d, "trk", n, now);
      });
      commit(d);
      toast(t("cr.allDone", { n: others.length }), t("btn.undo"), function () {
        var d2 = data, now2 = Date.now();
        keep.forEach(function (x) { d2 = C.put(d2, "trk", x, now2); });
        commit(d2);
      });
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // One track per line; "1. Title", "Title - 3:45" and "Title 3:45"
  // are all read (the number is dropped, the length kept).
  function parseTrackLines(text) {
    return String(text || "").split(/\r?\n/).map(function (l) {
      var s = l.trim().replace(/^\d{1,3}\s*[.)\-–]\s*/, "");
      var m = /^(.*?)[\s\-–—|·]*\(?((?:\d{1,2}:)?\d{1,3}:\d{2})\)?$/.exec(s), dur = 0;
      if (m && m[1].trim()) { dur = parseDur(m[2]); s = m[1].trim(); }
      return { t: s, dur: dur > 0 ? dur : 0 };
    }).filter(function (x) { return x.t; });
  }
  function addTracksDialog(tt) {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("trk.addTitle")));
    var ta = input("textarea", "", { rows: "6", maxlength: "20000", placeholder: t("trk.ph") });
    dlg.appendChild(field(t("trk.lines"), ta, el("span", "hint", t("trk.linesHint"))));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.add"), "btn pri", function () {
      var rows = parseTrackLines(ta.value);
      if (!rows.length) { ta.focus(); return; }
      var have = C.tracksOf(data, tt.id), now = Date.now(), d = data;
      var no = have.filter(function (r) { return r.disc === 1; }).length;
      rows.slice(0, C.MAX_TRK_PER - have.length).forEach(function (x) {
        var id = C.uid();
        if (rows.length === 1) trkOpen[id] = 1;
        d = C.put(d, "trk", { id: id, ti: tt.id, no: ++no, disc: 1, t: x.t, dur: x.dur, lang: currentTitle().lang }, now);
      });
      dlg.close();
      commit(d);
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
    ta.focus();
  }

  function editionsSection(tt) {
    var s = el("section", "sec");
    s.id = "ed-med";
    s.appendChild(el("h3", "", t("sec.med")));
    var list = C.editionsOf(data, tt.id);
    if (!list.length) s.appendChild(el("p", "muted", t("med.none")));
    list.forEach(function (e) { s.appendChild(editionBox(e)); });
    if (list.length < C.MAX_FMTS) s.appendChild(button(t("med.add"), "btn small", function () {
      var kinds = list.map(function (x) { return x.k; });
      var k = C.MED_KINDS.filter(function (x) { return kinds.indexOf(x) < 0; })[0] || "ot";
      commit(C.put(data, "med", { id: C.uid(), ti: tt.id, k: k }, Date.now()));
    }));
    if (!$("pub-dists")) {
      var dl = el("datalist");
      dl.id = "pub-dists";
      DISTS.forEach(function (n) { var o = el("option"); o.value = n; dl.appendChild(o); });
      document.body.appendChild(dl);
    }
    return s;
  }
  function editionBox(e) {
    var box = el("div", "fmt");
    function cur() { return C.find(data, "med", e.id) || e; }
    var head = el("div", "fmt-head");
    var k = select(C.MED_KINDS.map(function (x) { return [x, t("med." + x)]; }), e.k);
    k.setAttribute("aria-label", t("med.kind"));
    k.addEventListener("change", function () { writeRow("med", e.id, { k: k.value }); });
    head.appendChild(k);
    var bc = button(t("fmt.barcode"), "btn small", function () { upcBarcodeDialog(e.id); });
    bc.disabled = !e.upc;
    head.appendChild(bc);
    // Wave M3: a CD, vinyl or cassette goes to Stock as a product (UPC/EAN = SKU)
    var stk = button("📦 " + t("send.stock"), "btn small", function () {
      flushEdits();
      var c = cur(), x = currentTitle();
      if (c && x) openAt("stock", { newItem: C.stockPrefillMed(x, c, t("med." + c.k)) });
    });
    stk.hidden = e.k === "dig";
    k.addEventListener("change", function () { stk.hidden = k.value === "dig"; });
    head.appendChild(stk);
    head.appendChild(button(t("med.del"), "btn small danger", function () {
      var keep = JSON.parse(JSON.stringify(cur()));
      commit(C.remove(data, "med", e.id, Date.now()));
      toast(t("med.removed"), t("btn.undo"), function () { commit(C.put(data, "med", keep, Date.now())); });
    }));
    box.appendChild(head);
    var g = el("div", "grid");
    var ui = input("text", e.upc, { inputmode: "numeric", maxlength: "20", autocomplete: "off", spellcheck: "false" });
    var hint = el("span", "hint");
    var row = el("span", "inrow");
    row.appendChild(ui);
    row.appendChild(button(t("code.next"), "btn small", function () {
      giveNextUpc(function (c) { ui.value = c; upcHint(hint, c, e.id); writeRow("med", e.id, { upc: c }); bc.disabled = false; });
    }));
    ui.addEventListener("input", function () {
      later(function () {
        upcHint(hint, ui.value, e.id);
        var p = C.parseUpc(ui.value);
        var v = ui.value.trim() ? (p.ok ? p.upc : null) : "";
        bc.disabled = !v;
        if (v !== null) writeRow("med", e.id, { upc: v });
      }, ui);
    });
    var fu = field(t("med.upc"), row, hint);
    fu.classList.add("wide");
    g.appendChild(fu);
    upcHint(hint, ui.value, e.id);
    function txt(key, label, max, attrs) {
      var i = input("text", e[key], Object.assign({ maxlength: String(max) }, attrs || {}));
      i.addEventListener("input", function () { later(function () { var p = {}; p[key] = i.value; writeRow("med", e.id, p); }, i); });
      g.appendChild(field(label, i));
    }
    txt("cat", t("med.cat"), 40);
    var pr = input("number", e.price || "", { min: "0", max: "1000000", step: "0.01", inputmode: "decimal" });
    pr.addEventListener("input", function () { later(function () { writeRow("med", e.id, { price: pr.value === "" ? 0 : C.num(pr.value, 0, 1e6, 2) }); }, pr); });
    g.appendChild(field(t("fmt.price", { cur: data.set.cur }), pr));
    txt("dist", t("med.dist"), 80, { list: "pub-dists", autocomplete: "off" });
    txt("note", t("fmt.note"), 200);
    box.appendChild(g);
    return box;
  }
  function upcBarcodeDialog(medId) {
    flushEdits();
    var e = C.find(data, "med", medId);
    if (!e || !e.upc) return;
    var label = e.upc.length === 12 ? "UPC" : "EAN";
    var svg = C.barcodeSvg(C.upcKey(e.upc), data.blocks, { label: label, code: e.upc });
    if (!svg) return;
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("bc.title", { fmt: t("med." + e.k) })));
    var prev = el("div", "bc-prev");
    var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    var im = el("img");
    im.alt = label + " " + e.upc;
    im.src = url;
    prev.appendChild(im);
    dlg.appendChild(prev);
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.copy") + " " + label, "btn", function () { copyText(e.upc); }));
    acts.appendChild(button(t("bc.svg"), "btn", function () { saveBlob(new Blob([svg], { type: "image/svg+xml" }), label + "-" + e.upc + ".svg", "image/svg+xml", ".svg"); }));
    acts.appendChild(button(t("btn.close"), "btn pri", function () { dlg.close(); }));
    dlg.appendChild(acts);
    dlg.addEventListener("close", function () { setTimeout(function () { URL.revokeObjectURL(url); }, 2000); });
    showDialog(dlg);
  }

  // Codes tab: ISRC and GS1 prefixes, release codes used elsewhere.
  function renderMusicCodes(sec) {
    var cl = C.codeClashes(data);
    if (cl.length) {
      var wb = el("div", "warnbox");
      wb.appendChild(el("strong", "", t("mclash.title")));
      var ul = el("ul");
      ul.style.margin = "6px 0 0 18px";
      cl.forEach(function (c) {
        ul.appendChild(el("li", "", t("clash.one", { isbn: /^\d+$/.test(c.code) ? c.code : C.fmtIsrc(c.code), list: c.uses.map(codeUseLabel).join(", ") })));
      });
      wb.appendChild(ul);
      sec.appendChild(wb);
    }
    function codeList(box, rows, show) {
      if (!rows.length) return;
      var det = el("details");
      det.style.marginTop = "10px";
      det.appendChild(el("summary", "", t("blk.show", { n: rows.length })));
      var nums = el("ul", "nums");
      nums.style.marginTop = "6px";
      rows.forEach(function (r) {
        var li = el("li");
        li.appendChild(el("code", "isbn", show(r.code)));
        r.uses.forEach(function (us) {
          if (us.x) { li.appendChild(el("span", "muted", t("isbn.elsewhere"))); return; }
          li.appendChild(button(codeUseLabel(us), "linkish", function () { openTitle(us.title); }));
        });
        nums.appendChild(li);
      });
      det.appendChild(nums);
      box.appendChild(det);
    }
    function nextLine(box, code, shown) {
      var nl = el("div", "next");
      if (code) {
        nl.appendChild(el("span", "", shown.label));
        nl.appendChild(el("code", "isbn", shown.code));
        nl.appendChild(button(t("btn.copy"), "btn small", function () { copyText(shown.code); }));
      } else nl.appendChild(el("span", "muted", t("blk.full")));
      box.appendChild(nl);
    }
    // ISRC
    var hd = el("div", "ed-head");
    hd.appendChild(el("h2", "", t("isrcp.title")));
    hd.appendChild(button(t("isrcp.add"), "btn pri", function () { prefixDialog("isrcb"); }));
    sec.appendChild(hd);
    if (!data.isrcb.length) sec.appendChild(el("p", "muted", t("isrcp.none")));
    var y = thisYear();
    data.isrcb.forEach(function (b) {
      var u = C.isrcUsage(data, b.id);
      if (!u) return;
      var box = el("div", "block");
      var bh = el("div", "block-head");
      bh.appendChild(el("strong", "", b.p));
      if (b.note) bh.appendChild(el("span", "muted", b.note));
      bh.appendChild(el("span", "spacer"));
      bh.appendChild(button(t("prefix.del"), "btn small danger", function () { removePrefix("isrcb", b); }));
      box.appendChild(bh);
      box.appendChild(el("div", "muted", t("isrcp.used", { n: u.used })));
      var nx = C.nextIsrc(data, b.id, y);
      nextLine(box, nx, { label: t("isrcp.next", { y: y }), code: C.fmtIsrc(nx) });
      codeList(box, u.rows, C.fmtIsrc);
      sec.appendChild(box);
    });
    // GS1
    var hu = el("div", "ed-head");
    hu.appendChild(el("h2", "", t("upcp.title")));
    hu.appendChild(button(t("upcp.add"), "btn pri", function () { prefixDialog("upcb"); }));
    sec.appendChild(hu);
    if (!data.upcb.length) sec.appendChild(el("p", "muted", t("upcp.none")));
    data.upcb.forEach(function (b) {
      var u = C.upcUsage(data, b.id);
      if (!u) return;
      var box = el("div", "block");
      var bh = el("div", "block-head");
      bh.appendChild(el("strong", "", b.p + " · " + (b.f === "upc" ? "UPC-A" : "EAN-13")));
      if (b.note) bh.appendChild(el("span", "muted", b.note));
      bh.appendChild(el("span", "spacer"));
      bh.appendChild(button(t("prefix.del"), "btn small danger", function () { removePrefix("upcb", b); }));
      box.appendChild(bh);
      box.appendChild(el("div", "muted", t("blk.used", { used: u.used, size: u.size, free: u.free })));
      var meter = el("div", "meter"), bar = el("i");
      bar.style.width = Math.min(100, Math.round(100 * u.used / u.size)) + "%";
      meter.appendChild(bar);
      box.appendChild(meter);
      var nx = C.nextUpc(data, b.id);
      nextLine(box, nx, { label: t("blk.next"), code: nx });
      codeList(box, u.rows, function (c) { return b.f === "upc" ? c.slice(1) : c; });
      sec.appendChild(box);
    });
    // Used elsewhere
    var xs = el("section", "sec");
    xs.appendChild(el("h3", "", t("codex.title")));
    xs.appendChild(el("p", "muted", t("codex.hint")));
    var xl = el("ul", "nums");
    xl.style.margin = "8px 0";
    if (!data.codex.length) xl.appendChild(el("li", "muted", t("x.none")));
    data.codex.forEach(function (x) {
      var li = el("li");
      li.appendChild(el("code", "isbn", /^\d+$/.test(x.id) ? x.id : C.fmtIsrc(x.id)));
      if (x.note) li.appendChild(el("span", "", x.note));
      li.appendChild(button(t("btn.remove"), "btn small", function () {
        var keep = JSON.parse(JSON.stringify(x));
        commit(C.remove(data, "codex", x.id, Date.now()));
        toast(t("x.removed"), t("btn.undo"), function () { commit(C.put(data, "codex", keep, Date.now())); });
      }));
      xl.appendChild(li);
    });
    xs.appendChild(xl);
    xs.appendChild(button(t("codex.add"), "btn small", codexDialog));
    sec.appendChild(xs);
  }
  function prefixDialog(list) {
    var isrc = list === "isrcb";
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t(isrc ? "isrcp.add" : "upcp.add").replace(/^\+\s*/, "")));
    var p = input("text", "", { placeholder: isrc ? "GR-A1B" : "5201234", maxlength: "20", autocomplete: "off", spellcheck: "false" });
    if (!isrc) p.setAttribute("inputmode", "numeric");
    var hint = el("span", "hint");
    dlg.appendChild(field(t(isrc ? "isrcp.prefix" : "upcp.prefix"), p, hint));
    var f = select([["ean", t("upcp.ean")], ["upc", t("upcp.upc")]], "ean");
    if (!isrc) dlg.appendChild(field(t("upcp.f"), f));
    var n = input("text", "", { maxlength: "200" });
    dlg.appendChild(field(t("blk.note"), n));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("btn.add"), "btn pri", function () {
      var pb = isrc ? C.parseIsrcPrefix(p.value) : C.parseUpcPrefix(p.value, f.value);
      if (!pb) { hint.className = "hint bad"; hint.textContent = t(isrc ? "isrcp.bad" : "upcp.bad"); p.focus(); return; }
      if (data[list].some(function (b) { return b.p === pb.p && (isrc || b.f === pb.f); })) { hint.className = "hint bad"; hint.textContent = t("blk.dup"); return; }
      dlg.close();
      var row = { id: C.uid(), p: pb.p, note: n.value };
      if (!isrc) row.f = pb.f;
      commit(C.put(data, list, row, Date.now()));
    });
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); go.click(); } });
    showDialog(dlg);
    p.focus();
  }
  function removePrefix(list, b) {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("prefix.del")));
    dlg.appendChild(el("p", "", t("prefix.delAsk", { p: b.p })));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.remove"), "btn pri", function () {
      dlg.close();
      var keep = JSON.parse(JSON.stringify(b));
      commit(C.remove(data, list, b.id, Date.now()));
      toast(t("blk.removed"), t("btn.undo"), function () { commit(C.put(data, list, keep, Date.now())); });
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }
  function codexDialog() {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("codex.add").replace(/^\+\s*/, "")));
    var i = input("text", "", { maxlength: "20", autocomplete: "off", spellcheck: "false" });
    var hint = el("span", "hint");
    var n = input("text", "", { maxlength: "200" });
    dlg.appendChild(field(t("codex.code"), i, hint));
    dlg.appendChild(field(t("x.note"), n));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("btn.add"), "btn pri", function () {
      var pi = C.parseIsrc(i.value), pu = C.parseUpc(i.value);
      var id = pi.ok ? pi.isrc : pu.ok ? pu.upc : "";
      if (!id) { hint.className = "hint bad"; hint.textContent = t("codex.bad"); i.focus(); return; }
      dlg.close();
      commit(C.put(data, "codex", { id: id, note: n.value }, Date.now()));
      toast(t("x.done"));
    });
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); go.click(); } });
    showDialog(dlg);
    i.focus();
  }

  // The next free number from the house's blocks (asks which block when
  // there are several with room).
  function giveNextFree(done) {
    var open = data.blocks.map(function (b) { return { b: b, n: C.nextFree(data, b.id) }; }).filter(function (x) { return x.n; });
    if (!data.blocks.length) { toast(t("isbn.noBlock")); return; }
    if (!open.length) { toast(t("isbn.full")); return; }
    if (open.length === 1) { done(open[0].n); return; }
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("isbn.pickBlock")));
    open.forEach(function (x) {
      var b = button(x.b.p + (x.b.note ? " · " + x.b.note : "") + " → " + C.hyphen(x.n, data.blocks), "btn", function () { dlg.close(); done(x.n); });
      b.style.display = "block";
      b.style.width = "100%";
      b.style.marginBottom = "6px";
      b.style.whiteSpace = "normal";
      dlg.appendChild(b);
    });
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  function deleteTitle(tt) {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("del.title", { t: tt.t })));
    dlg.appendChild(el("p", "muted", t("del.body")));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.del"), "btn pri", function () {
      dlg.close();
      var keep = JSON.parse(JSON.stringify(tt));
      var keepTrk = JSON.parse(JSON.stringify(C.tracksOf(data, tt.id)));
      var keepMed = JSON.parse(JSON.stringify(C.editionsOf(data, tt.id)));
      setView({ name: "list", id: "" });
      commit(C.removeRelease(data, tt.id, Date.now()));
      if (tt.cov) dropCoverLater(tt.cov);
      toast(t("del.done", { t: tt.t }), t("btn.undo"), function () {
        var now = Date.now(), d = C.put(data, "titles", keep, now);
        keepTrk.forEach(function (r) { d = C.put(d, "trk", r, now); });
        keepMed.forEach(function (r) { d = C.put(d, "med", r, now); });
        commit(d);
        openTitle(keep.id);
      });
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ---------- 6. Cover picture ----------
  var COVER_MAX_IN = 60 * 1024 * 1024;
  function encodeCover(file) {
    return new Promise(function (resolve) {
      if (!file || file.size > COVER_MAX_IN || !/^image\//.test(file.type || "image/")) { resolve(null); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, 1600 / Math.max(w, h || 1));
        if (!w || !h) { URL.revokeObjectURL(url); resolve(null); return; }
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(w * k));
        cv.height = Math.max(1, Math.round(h * k));
        var g = cv.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (b) { resolve(b && b.size ? b : null); }, "image/jpeg", 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }
  // A file no live title points at leaves the disk after the Undo window.
  function dropCoverLater(name) {
    var fs = fsApi();
    if (!fs || !name) return;
    setTimeout(function () {
      if (C.coversInUse(data).indexOf(name) >= 0) return;
      var p = C.coverPath(name);
      if (p) Promise.resolve(fs.rm(p)).catch(function () { /* already gone */ });
    }, 15000);
  }
  function coverBox(tt) {
    var box = el("div", "cover-box"), fs = fsApi();
    var th = el("span", "thumb");
    coverInto(th, tt);
    box.appendChild(th);
    var acts = el("div", "cover-acts");
    if (!fs) acts.appendChild(el("p", "muted", t("cov.noDisk")));
    else {
      acts.appendChild(button(tt.cov ? t("cov.change") : "📷 " + t("cov.add"), "btn", function () {
        pickFile("image/*").then(function (file) {
          if (!file) return;
          return encodeCover(file).then(function (blob) {
            if (!blob) { toast(t("cov.bad")); return; }
            var cur = currentTitle();
            if (!cur) return;
            var nm = safeName(cur.id).toLowerCase() + "-" + rnd6() + ".jpg";
            return Promise.resolve(fs.writeBlob(C.COVER_DIR + "/" + nm, blob)).then(function () {
              var old = cur.cov;
              writeTitle({ cov: nm }, true);
              if (old) dropCoverLater(old);
            });
          });
        }).catch(function () { toast(t("cov.noDisk")); });
      }));
      if (tt.cov) acts.appendChild(button(t("btn.remove"), "btn danger", function () {
        var old = tt.cov;
        writeTitle({ cov: "" }, true);
        dropCoverLater(old);
      }));
      acts.appendChild(el("p", "muted", t("cov.hint")));
    }
    box.appendChild(acts);
    return box;
  }

  // The Book cover dialog of Layout, filled in from this title and
  // format (Layout's own deep link { cover }); nothing is made there
  // until Create.
  function coverInLayout(tt, fmtId) {
    flushEdits();
    tt = currentTitle() || tt;
    var f = tt && tt.fmts.filter(function (x) { return x.id === fmtId; })[0];
    if (!f) return;
    var price = "";
    if (f.price) {
      try { price = new Intl.NumberFormat(LOCALE, { style: "currency", currency: data.set.cur }).format(f.price); }
      catch (e) { price = f.price + " " + data.set.cur; }
    }
    var pre = {
      title: tt.t, sub: tt.sub, author: C.authors(tt).join(", "), blurb: tt.blurb, imprint: data.set.imp,
      isbn: f.isbn, isbnShown: f.isbn ? C.hyphen(f.isbn, data.blocks) : "", price: price,
      pages: f.pages || 0, w: f.w || 0, h: f.h || 0, spine: f.sp || 0, sheet: f.sht || 0
    };
    var p = tt.cov ? C.coverPath(tt.cov) : null;
    if (p) pre.img = p;
    try { window.parent.__orosOpenAt("layout", { cover: pre }); }
    catch (e) { toast(t("cov.noLayout")); }
  }

  // ---------- 6a. Release plan (wave P4) ----------
  var PF = window.OrosPublishFeed;
  // Wave M3: a music release's plan names each step in the app's language.
  function planOpts(music) {
    return music ? { music: true, name: function (k) { return PF ? PF.stage(k, "", LANG) : k; } } : null;
  }
  function stageName(st) { return PF ? PF.stage(st.k, st.n, LANG) : (st.n || st.k); }
  function todayYmd() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function writePlan(plan) {
    writeTitle({ plan: C.sortPlan(plan) });
    renderPlan();
  }
  // Writer translations linked to this title (WR-CAT proposal 1): Writer's
  // own per-device summary oros-writer-tr-sum, id → [pct, words, name,
  // from, to, source doc, done words, when, title id, deadline, goal].
  // Read only; a row opens the project in Writer.
  var TR_SUM = "oros-writer-tr-sum";
  function linkedTranslations(id) {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(TR_SUM) || "null"); } catch (e) { o = null; }
    if (!o || typeof o !== "object") return [];
    return Object.keys(o).filter(function (k) {
      var r = o[k];
      return /^tr[a-z0-9]{6,30}$/.test(k) && Array.isArray(r) && r[8] === id;
    }).map(function (k) { return { id: k, r: o[k] }; });
  }
  function renderTranslations(box, tt) {
    var list = linkedTranslations(tt.id);
    if (!list.length) return;
    var wrap = el("div", "plan-tr");
    wrap.appendChild(el("h4", "", t("plan.tr")));
    var ul = el("ul", "plan-list");
    list.forEach(function (x) {
      var r = x.r, li = el("li", "step");
      var bits = String(r[2] || "").slice(0, 200) + " · " + t("plan.trRow", { from: String(r[3] || "").toUpperCase(), to: String(r[4] || "").toUpperCase(),
        p: (Number(r[0]) || 0).toLocaleString(LOCALE), d: (Math.floor(Number(r[6]) || 0)).toLocaleString(LOCALE), w: (Math.floor(Number(r[1]) || 0)).toLocaleString(LOCALE) });
      if (C.okYmd(r[9])) bits += " · " + t("plan.trDue", { d: fmtDate(r[9]) });
      li.appendChild(el("span", "step-name", bits));
      li.appendChild(button(t("plan.trOpen"), "btn small", function () { openAt("writer", { translate: x.id }); }));
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    box.appendChild(wrap);
  }
  function renderPlan() {
    var box = $("ed-plan"), tt = currentTitle();
    if (!box || !tt) return;
    box.textContent = "";
    box.appendChild(el("h3", "", t(C.kbLinked(tt) ? "kb.title" : "plan.title")));
    renderTranslations(box, tt);
    if (C.kbLinked(tt)) { renderKbPlan(box, tt); return; }      // KB-PUB: the steps are the card's columns
    var plan = tt.plan || [];
    if (!plan.length) {
      box.appendChild(el("p", "muted", t(C.isMusic(tt) ? "plan.noneMus" : "plan.none")));
      var mk = button(t("plan.make"), "btn small pri", function () { writePlan(C.makePlan(currentTitle().rel, [], C.uid, planOpts(C.isMusic(currentTitle())))); });
      mk.disabled = !tt.rel;
      box.appendChild(mk);
      if (!tt.rel) box.appendChild(el("p", "muted small", t("plan.noRel")));
      var lk0 = kbLinkButton();
      if (lk0) { var ar0 = el("div", "send-row"); ar0.appendChild(lk0); box.appendChild(ar0); }
      return;
    }
    var today = todayYmd(), ps = C.planState(tt, today);
    var sum = el("p", "plan-sum" + (ps.late.length ? " bad" : ""));
    var bits = [];
    if (ps.late.length) bits.push(t("plan.lateN", { n: ps.late.length }));
    if (ps.next) bits.push(t("plan.next", { s: stageName(ps.next), d: fmtDate(ps.next.d) }));
    if (!ps.late.length && !ps.next) bits.push(ps.done === ps.total ? t("plan.allDone") : "");
    sum.textContent = bits.filter(Boolean).join(" · ");
    box.appendChild(sum);
    var ul = el("ul", "plan-list");
    C.sortPlan(plan).forEach(function (st) {
      var li = el("li", "step" + (st.done ? " done" : "") + (!st.done && st.d && st.d < today ? " late" : ""));
      var cb = input("checkbox", "");
      cb.checked = !!st.done;
      cb.setAttribute("aria-label", stageName(st));
      cb.addEventListener("change", function () { patchStep(st.id, { done: cb.checked ? 1 : 0 }); });
      li.appendChild(cb);
      var nm = el("span", "step-name", stageName(st));
      li.appendChild(nm);
      if (!st.done && st.d && st.d < today) li.appendChild(el("span", "badge late", t("plan.late")));
      var d = input("date", st.d);
      d.setAttribute("aria-label", stageName(st));
      d.addEventListener("change", function () { if (!d.value || C.okYmd(d.value)) patchStep(st.id, { d: d.value }); });
      li.appendChild(d);
      var del = button("✕", "icon-btn", function () { writePlan(currentTitle().plan.filter(function (x) { return x.id !== st.id; })); });
      del.setAttribute("aria-label", t("plan.del"));
      del.title = t("plan.del");
      li.appendChild(del);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var acts = el("div", "send-row");
    var rd = button(t("plan.redate"), "btn small", function () { var c = currentTitle(); writePlan(C.makePlan(c.rel, c.plan, C.uid, planOpts(C.isMusic(c)))); });
    rd.disabled = !tt.rel;
    rd.title = t("plan.redateHint");
    acts.appendChild(rd);
    acts.appendChild(button(t("plan.add"), "btn small", addStepDialog));
    acts.appendChild(button("✅ " + t("plan.todo"), "btn small", planToTodo));
    var lk = kbLinkButton();   // KB-LINK2
    if (lk) acts.appendChild(lk);
    box.appendChild(acts);
  }

  // ---------- 6a'. Steps from Kanban (KB-PUB, Chris 2026-12-12) ----------
  // A title linked to a Kanban card (t.kb { b, c }, publish/kbflow.js)
  // shows the board's Author Portal step columns as its steps: done = the
  // card stands past the step's column. Ticking moves the card to the next
  // step, unticking moves it back (one Undo); the card's own moves in
  // Kanban arrive here through the storage event. Titles link by name on
  // their own (kbAutoLink); Unlink keeps them unlinked (t.kb { x: 1 }).
  var KB_KEY = "oros-kanban-data", kbRaw = null, kbData = null;
  function kanbanData() {
    var raw = null;
    try { raw = localStorage.getItem(KB_KEY); } catch (e) { raw = null; }
    if (raw !== kbRaw) {
      kbRaw = raw;
      try { kbData = raw ? JSON.parse(raw) : null; } catch (e) { kbData = null; }
    }
    return kbData;
  }
  function kbAutoLink() {
    var K = window.OrosPublishKb, kd = kanbanData();
    if (!K || !kd || !data.titles.length) return false;
    var add = K.autoLinks(data.titles, kd);
    if (!add.length) return false;
    var next = data, now = Date.now();
    add.forEach(function (a) {
      var tt = C.find(next, "titles", a.id);
      if (tt) next = C.put(next, "titles", Object.assign({}, tt, { kb: a.kb }), now);
    });
    commit(next, true);
    return true;
  }
  function kbColName(board, id) {
    var n = "";
    (board.columns || []).forEach(function (c) { if (c && c.id === id) n = String(c.name || ""); });
    return n;
  }
  function renderKbPlan(box, tt) {
    var K = window.OrosPublishKb, f = K ? K.flow(kanbanData(), tt.kb) : null;
    var acts = el("div", "send-row");
    var un = button(t("kb.unlink"), "btn small", function () { writeTitle({ kb: { x: 1 } }); renderPlan(); });
    un.title = t("kb.unlinkHint");
    if (!f) {
      box.appendChild(el("p", "muted", t("kb.gone")));
      acts.appendChild(un);
      box.appendChild(acts);
      return;
    }
    box.appendChild(el("p", "muted small", t("kb.card", { b: f.board.name || "", c: f.col })));
    var parts = f.steps.length ? f.steps[f.steps.length - 1].part + 1 : 0, part = -1, ul = null;
    f.steps.forEach(function (st) {
      if (st.part !== part) {
        part = st.part;
        if (parts > 1) box.appendChild(el("h4", "", t("kb.part", { n: part + 1 })));
        ul = el("ul", "plan-list");
        box.appendChild(ul);
      }
      var li = el("li", "step" + (st.done ? " done" : ""));
      var cb = input("checkbox", "");
      cb.checked = st.done;
      cb.setAttribute("aria-label", st.name);
      cb.addEventListener("change", function () { kbTick(tt.id, st.col, cb.checked); });
      li.appendChild(cb);
      var nm = el("span", "step-name", st.name);
      if (st.about) nm.title = st.about;
      li.appendChild(nm);
      if (st.cur && !st.done) li.appendChild(el("span", "badge", t("kb.cur")));
      ul.appendChild(li);
    });
    box.appendChild(el("p", "muted small", t("kb.hint")));
    acts.appendChild(button(t("kb.open"), "btn small", function () { openAt("kanban", { board: f.board.id, col: f.board.columns[f.ci].id, card: f.card.id }); }));
    acts.appendChild(un);
    box.appendChild(acts);
  }
  function kbTick(titleId, colId, on) {
    var K = window.OrosPublishKb, tt = C.find(data, "titles", titleId);
    var f = K && tt && C.kbLinked(tt) ? K.flow(kanbanData(), tt.kb) : null;
    var tg = f ? K.target(f, colId, on) : null;
    if (!tg) { renderPlan(); return; }
    var name = kbColName(f.board, tg.to);
    if (tg.steps.length < 2) { kbMove(tt.kb, tg.to, name, true); return; }
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("kb.askT")));
    dlg.appendChild(el("p", "", t("kb.ask", { c: name, s: tg.steps.join(", ") })));
    var acts = el("div", "acts"), moved = false;
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("kb.go"), "btn pri", function () { moved = true; dlg.close(); kbMove(tt.kb, tg.to, name, true); }));
    dlg.appendChild(acts);
    dlg.addEventListener("close", function () { if (!moved) renderPlan(); });
    showDialog(dlg);
  }
  function kbMove(link, to, name, undoable) {
    var K = window.OrosPublishKb, M = window.OrosKanbanModel;
    if (!K || !M) { toast(t("kb.noModel")); renderPlan(); return; }
    var r = K.move(M, kanbanData(), link, to, Date.now());
    if (!r) { toast(t("kb.fail")); renderPlan(); return; }
    try { localStorage.setItem(KB_KEY, JSON.stringify(r.data)); }
    catch (e) { toast(t("kb.fail")); renderPlan(); return; }      // R30: never silent
    // SY-AD: Kanban may never have been opened on this device; its data must still sync
    var api = syncApi();
    try {
      if (api && typeof api.adoptKey === "function") api.adoptKey(KB_KEY);
      else if (api && typeof api.markDirty === "function") api.markDirty();
    } catch (e) { /* the next change syncs it */ }
    renderPlan();
    if (!undoable) return;
    var back = kbColName(r.data.boards.filter(function (b) { return b.id === link.b; })[0] || { columns: [] }, r.from);
    toast(t("kb.moved", { c: name }), t("btn.undo"), function () { kbMove(link, r.from, back, false); });
  }
  // KB-LINK2 (Γλαρόλυκοι inbox gl-20261214-kbpub-linking, Chris 2026-12-14):
  // the cards of the boards with Author Portal steps, near names first, then
  // the last moved; a search narrows them. A card another title holds says
  // which and cannot be picked (one card, one title).
  var KB_PICK_MAX = 60;
  // every title without a card: the button, when a board has Author Portal steps
  function kbLinkButton() {
    var K = window.OrosPublishKb, kd = kanbanData();
    if (!K || typeof K.candidates !== "function" || !kd || !K.stepBoards(kd).length) return null;
    return button(t("kb.link"), "btn small", kbPickDialog);
  }
  function kbPickDialog() {
    var tt = currentTitle(), K = window.OrosPublishKb, kd = kanbanData();
    if (!tt || !K || !kd) return;
    var all = K.candidates(data.titles, kd, tt.id);
    if (!all.length) { toast(t("kb.noCard")); return; }
    var dlg = el("dialog", "kb-pick");
    dlg.setAttribute("aria-labelledby", "kb-pick-h");
    var h = el("h3", "", t("kb.pickT"));
    h.id = "kb-pick-h";
    dlg.appendChild(h);
    dlg.appendChild(el("p", "muted small", t("kb.pickHint", { t: tt.t || "" })));
    var q = input("search", "", { maxlength: "120", autocomplete: "off" });
    dlg.appendChild(field(t("kb.pickFind"), q));
    var ul = el("ul", "kb-pick-list");
    dlg.appendChild(ul);
    var more = el("p", "muted small", "");
    dlg.appendChild(more);
    function draw() {
      ul.textContent = "";
      var f = K.fold(q.value), list = f ? all.filter(function (x) { return K.fold(x.text).indexOf(f) >= 0 || K.fold(x.board + " " + x.col).indexOf(f) >= 0; }) : all;
      list.slice(0, KB_PICK_MAX).forEach(function (x) {
        var li = el("li", "");
        var b = button("", "kb-pick-row" + (x.near ? " near" : ""), function () {
          if (x.taken) return;
          dlg.close();
          writeTitle({ kb: { b: x.b, c: x.c } });
          renderPlan();
          toast(t("kb.linked", { c: x.text }));
        });
        b.appendChild(el("span", "kb-pick-name", x.text || "—"));
        b.appendChild(el("span", "muted small", x.board + " › " + x.col + (x.near ? " · " + t("kb.pickNear") : "")));
        if (x.taken) { b.disabled = true; b.appendChild(el("span", "muted small", t("kb.pickTaken", { t: x.taken }))); }
        li.appendChild(b);
        ul.appendChild(li);
      });
      if (!list.length) ul.appendChild(el("li", "muted", t("kb.pickNone")));
      more.textContent = list.length > KB_PICK_MAX ? t("kb.pickMore", { n: list.length - KB_PICK_MAX }) : "";
    }
    q.addEventListener("input", draw);
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    draw();
    q.focus();
  }
  function patchStep(id, patch) {
    var tt = currentTitle();
    if (!tt) return;
    writePlan((tt.plan || []).map(function (x) { return x.id === id ? Object.assign({}, x, patch) : x; }));
  }
  function addStepDialog() {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("plan.add").replace(/^\+\s*/, "")));
    var n = input("text", "", { maxlength: "80" });
    dlg.appendChild(field(t("plan.addName"), n));
    var d = input("date", "");
    dlg.appendChild(field(t("plan.date"), d));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("btn.add"), "btn pri", function () {
      var tt = currentTitle();
      if (!tt || !n.value.trim() || (tt.plan || []).length >= C.MAX_PLAN) return;
      dlg.close();
      writePlan((tt.plan || []).concat([{ id: C.uid(), k: "x", n: n.value.trim(), d: C.okYmd(d.value) ? d.value : "", done: 0 }]));
    });
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); go.click(); } });
    showDialog(dlg);
    n.focus();
  }
  function planToTodo() {
    flushEdits();
    var tt = currentTitle();
    if (!tt) return;
    var open = C.sortPlan((tt.plan || []).filter(function (x) { return !x.done; }));
    if (!open.length) { toast(t("plan.todoNone")); return; }
    var items = open.map(function (x) {
      return { text: stageName(x) + " · " + tt.t, note: x.d ? t("plan.todoBy", { d: fmtDate(x.d), t: tt.t }) : tt.t };
    });
    openAt("todo", { addItems: { newList: tt.t.slice(0, 60), from: t("app.name"), items: items.slice(0, 50) } });
  }

  // ---------- 6b. To other apps (wave P2) ----------
  // The shop gets a draft through Connected services (the person's own
  // WooCommerce keys, kept by the shell); Stock, Newsletter and Writer
  // get prefills they show before anything is saved.
  var sendFmt = { title: "", fmt: "" };
  function links() {
    try { return window.parent && window.parent !== window && window.parent.orosLinks && typeof window.parent.orosLinks.list === "function" ? window.parent.orosLinks : null; }
    catch (e) { return null; }
  }
  function openAt(app, target) {
    try { window.parent.__orosOpenAt(app, target); return true; }
    catch (e) { toast(t("send.noApp")); return false; }
  }
  function fmtLabel(tt, f) { return tt.fmts.length > 1 ? t("fmt." + f.k) : ""; }
  function money(v, cur) {
    cur = cur || data.set.cur;
    try { return new Intl.NumberFormat(LOCALE, { style: "currency", currency: cur }).format(v); }
    catch (e) { return v + " " + cur; }
  }
  function shopAcct(f) {
    var Lk = links();
    var list = Lk ? Lk.list("woo") : [];
    return f.wp ? list.filter(function (a) { return a.id === f.wp.a; })[0] || null : null;
  }
  // https only: an address the person typed for their own shop
  function shopUrl(a, path) {
    var site = a && typeof a.site === "string" ? a.site.replace(/\/+$/, "") : "";
    return /^https:\/\/[^\s\/?#@]+(\/[^\s?#]*)?$/i.test(site) ? site + path : "";
  }
  // a name from the shop as plain text: tags out, entities decoded (shown with textContent)
  function shopText(v) {
    var ent = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
    return String(v || "").replace(/<[^>]*>/g, "").replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,6});/gi, function (all, e) {
      var cp = e[0] !== "#" ? null : (e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      if (cp === null) return ent[e.toLowerCase()] || all;
      return cp > 31 && cp < 0x110000 && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : all;
    }).replace(/\s+/g, " ").trim().slice(0, 120);
  }
  function sendBox(tt) {
    var box = el("section", "sec send");
    box.appendChild(el("h3", "", t("send.title")));
    box.appendChild(el("p", "muted small", t("send.hint")));
    if (sendFmt.title !== tt.id || !tt.fmts.some(function (f) { return f.id === sendFmt.fmt; })) {
      sendFmt = { title: tt.id, fmt: tt.fmts.length ? tt.fmts[0].id : "" };
    }
    function cur() {
      var x = currentTitle();
      return x && x.fmts.filter(function (f) { return f.id === sendFmt.fmt; })[0];
    }
    var row = el("div", "send-row");
    var link = el("p", "send-link");
    function showLink() {
      link.textContent = "";
      var f = cur(), a = f && shopAcct(f), u = a ? shopUrl(a, "/wp-admin/post.php?post=" + f.wp.id + "&action=edit") : "";
      if (!f || !f.wp) { link.hidden = true; return; }
      link.hidden = false;
      link.appendChild(el("span", "", t("send.linked", { id: f.wp.id }) + " "));
      if (u) {
        var an = el("a", "", t("send.open"));
        an.href = u;
        an.target = "_blank";
        an.rel = "noopener noreferrer";
        link.appendChild(an);
      }
    }
    if (tt.fmts.length > 1) {
      var fs = select(tt.fmts.map(function (f) { return [f.id, t("fmt." + f.k) + (f.isbn ? " · " + C.hyphen(f.isbn, data.blocks) : "")]; }), sendFmt.fmt);
      fs.addEventListener("change", function () { sendFmt.fmt = fs.value; showLink(); });
      box.appendChild(field(t("send.fmt"), fs));
    }
    var fmtBtns = [
      button("🛍️ " + t("send.shop"), "btn small", function () { var f = cur(); if (f) shopDialog(f.id); }),
      button("📦 " + t("send.stock"), "btn small", function () {
        flushEdits();
        var x = currentTitle(), f = cur();
        if (x && f) openAt("stock", { newItem: C.stockPrefill(x, f, fmtLabel(x, f)) });
      })
    ];
    fmtBtns.forEach(function (b) { b.disabled = !tt.fmts.length; row.appendChild(b); });
    row.appendChild(button("📰 " + t("send.news"), "btn small", function () {
      flushEdits();
      var x = currentTitle(), f = cur(), a = f && shopAcct(f);
      if (!x) return;
      var href = a ? shopUrl(a, "/?p=" + f.wp.id) : "";
      openAt("newsletter", { asAdd: { blocks: C.newsBlocks(x, { btn: t("news.btn"), href: href }), subj: x.t } });
    }));
    row.appendChild(button("📝 " + t("send.pr"), "btn small", function () {
      flushEdits();
      var x = currentTitle();
      if (!x) return;
      var S = {};
      ["head", "lead", "leadNoA", "leadImp", "leadImpNoA", "rel", "about", "details", "pages", "contact", "docTitle"].forEach(function (k) { S[k] = t("pr." + k); });
      var rows = x.fmts.map(function (f) {
        return { label: t("fmt." + f.k), isbn: f.isbn ? C.hyphen(f.isbn, data.blocks) : "", pages: f.pages || 0, price: f.price ? money(f.price) : "" };
      });
      openAt("writer", { newDoc: C.pressRelease(x, rows, S, { imp: data.set.imp, rel: fmtDate(x.rel) }) });
    }));
    // a planned post about this title (wave P12)
    row.appendChild(button("📣 " + t("post.link"), "btn small", function () {
      flushEdits();
      var x = currentTitle();
      if (!x) return;
      setView({ name: "posts", id: "" });
      prefs.tab = "posts";
      savePrefs();
      render();
      postDialog(null, { ti: x.id, img: C.coverPath(x.cov) || "" });
    }));
    // the release kit in Atelier (wave P9): post, story, banner, bookmark, poster
    row.appendChild(button("🎨 " + t("kit.btn"), "btn small", function () {
      flushEdits();
      var x = currentTitle();
      if (!x) return;
      var f = cur() || x.fmts.filter(function (y) { return y.price > 0; })[0];
      var q = C.quotes(x)[0];
      openAt("atelier", { releaseKit: { title: x.t, sub: x.sub, author: C.authors(x).join(", "),
        line: x.rel && x.rel > todayYmd() ? t("kit.lineOn", { d: fmtDate(x.rel) }) : t("kit.lineNow"),
        price: f && f.price ? money(f.price) : "", imprint: data.set.imp, quote: q ? q.q : "", img: C.coverPath(x.cov) || "" } });
    }));
    // merge audit item 13 (Chris 2026-11-13, "only a button"): the Public
    // Domain Calculator looks up the title's first author (or the title).
    // Its deep link { author, title, died? }; nothing is stored there.
    row.appendChild(button("⚖️ " + t("pd.btn"), "btn small", function () {
      flushEdits();
      var x = currentTitle();
      if (!x) return;
      openAt("pubdomain", { author: C.authors(x)[0] || "", title: x.t || "" });
    }));
    box.appendChild(row);
    if (!tt.fmts.length) box.appendChild(el("p", "muted small", t("send.noFmt")));
    box.appendChild(link);
    showLink();
    return box;
  }

  function shopDialog(fmtId) {
    flushEdits();
    var tt = currentTitle();
    var f = tt && tt.fmts.filter(function (x) { return x.id === fmtId; })[0];
    if (!f) return;
    var Lk = links();
    var accts = Lk ? Lk.list("woo") : [];
    var dlg = el("dialog", "shop-dlg");
    dlg.appendChild(el("h3", "", t("shop.title", { fmt: t("fmt." + f.k) })));
    var acts = el("div", "acts");
    if (!accts.length) {
      dlg.appendChild(el("p", "", t("shop.none")));
      acts.appendChild(button(t("btn.close"), "btn", function () { dlg.close(); }));
      acts.appendChild(button(t("shop.connect"), "btn pri", function () { dlg.close(); openAt("settings", "services"); }));
      dlg.appendChild(acts);
      showDialog(dlg);
      return;
    }
    var pick = select(accts.map(function (a) { return [a.id, a.name || a.site || a.id]; }),
      f.wp && accts.some(function (a) { return a.id === f.wp.a; }) ? f.wp.a : accts[0].id);
    if (accts.length > 1) dlg.appendChild(field(t("shop.acct"), pick));
    dlg.appendChild(el("p", "muted", t("shop.what")));
    var msg = el("p", "shop-msg");
    msg.setAttribute("role", "status");
    dlg.appendChild(msg);
    var go = button(t("shop.go"), "btn pri", run);
    acts.appendChild(button(t("btn.close"), "btn", function () { dlg.close(); }));
    acts.appendChild(go);
    dlg.appendChild(acts);
    showDialog(dlg);

    function say(text, bad) { msg.textContent = text; msg.className = "shop-msg" + (bad ? " bad" : ""); }
    function fail(e) {
      var code = (e && e.code) || (typeof e === "string" ? e : "bad");
      var k = "shop.err." + code;
      say(t(k) === k ? t("shop.err.bad") : t(k), true);
      go.disabled = false;
    }
    function ok(x) { return x && x.status >= 200 && x.status < 300; }
    // the link lives on the format; a format removed meanwhile keeps nothing
    function remember(acct, id) {
      var x = currentTitle();
      if (!x || x.id !== tt.id || !x.fmts.some(function (y) { return y.id === f.id; })) return;
      writeTitle({ fmts: x.fmts.map(function (y) { return y.id === f.id ? Object.assign({}, y, { wp: { a: acct, id: id } }) : y; }) }, true);
    }
    function run() {
      var acct = pick.value;
      go.disabled = true;
      say(t("shop.busy"));
      flushEdits();
      var x = currentTitle() || tt;
      var ff = x.fmts.filter(function (y) { return y.id === f.id; })[0] || f;
      var reqs = [
        { m: "GET", path: "/data/currencies/current" },
        { m: "GET", path: "/settings/products/woocommerce_weight_unit" },
        { m: "GET", path: "/settings/products/woocommerce_dimension_unit" }
      ];
      if (ff.isbn) reqs.push({ m: "GET", path: "/products?sku=" + ff.isbn });
      Lk.call(acct, reqs).then(function (res) {
        var code = Lk.statusCode(res[0]);
        if (code) throw { code: code };
        var shopCur = res[0].data && typeof res[0].data.code === "string" ? res[0].data.code : "";
        var wu = ok(res[1]) && res[1].data ? String(res[1].data.value || "") : "";
        var du = ok(res[2]) && res[2].data ? String(res[2].data.value || "") : "";
        var found = ff.isbn && ok(res[3]) && Array.isArray(res[3].data) ? res[3].data.filter(function (p) { return p && p.id > 0; })[0] : null;
        if (found) {
          remember(acct, found.id);
          say(t("shop.exists", { name: shopText(found.name), id: found.id }));
          return;
        }
        var samePrice = !shopCur || shopCur === data.set.cur;
        var body = C.shopDraft(x, ff, { label: fmtLabel(x, ff), about: t("f.bio"), wu: wu, du: du, price: samePrice });
        return Lk.call(acct, [{ m: "POST", path: "/products", body: body }]).then(function (r) {
          var y = r[0];
          if (ok(y) && y.data && y.data.id > 0) {
            remember(acct, y.data.id);
            say(t("shop.done", { id: y.data.id }) + (samePrice || !ff.price ? "" : " " + t("shop.cur", { shop: shopCur, mine: data.set.cur })));
            return;
          }
          if (y && y.status === 400 && y.data && /sku/.test(String(y.data.code || ""))) { say(t("shop.dup"), true); go.disabled = false; return; }
          throw { code: Lk.statusCode(y) || "bad" };
        });
      }).catch(fail);
    }
  }

  // ---------- 6c2. From the shop (PB-SHOP, GL-SYNC2 W3) ----------
  // Reads the shop's simple products (read only) and lists what differs
  // (core.js fromShop); only the ticked changes are written (applyShop).
  // The brand chosen per shop is remembered on this device.
  var FS_KEY = "oros-publish-shopbrand";
  function fsBrandOf(acct) {
    try { var v = JSON.parse(localStorage.getItem(FS_KEY) || "{}"); return v && typeof v[acct] === "number" ? v[acct] : -1; }
    catch (e) { return -1; }
  }
  function fsKeepBrand(acct, id) {
    try { var v = JSON.parse(localStorage.getItem(FS_KEY) || "{}"); if (!v || typeof v !== "object") v = {}; v[acct] = id; localStorage.setItem(FS_KEY, JSON.stringify(v)); }
    catch (e) { /* not important */ }
  }
  function fromShopDialog() {
    flushEdits();
    var Lk = links();
    var accts = Lk ? Lk.list("woo") : [];
    var dlg = el("dialog", "shop-dlg fs-dlg");
    dlg.appendChild(el("h3", "", t("fs.title")));
    var acts = el("div", "acts");
    if (!accts.length) {
      dlg.appendChild(el("p", "", t("shop.none")));
      acts.appendChild(button(t("btn.close"), "btn", function () { dlg.close(); }));
      acts.appendChild(button(t("shop.connect"), "btn pri", function () { dlg.close(); openAt("settings", "services"); }));
      dlg.appendChild(acts);
      showDialog(dlg);
      return;
    }
    var pick = select(accts.map(function (a) { return [a.id, a.name || a.site || a.id]; }), accts[0].id);
    if (accts.length > 1) dlg.appendChild(field(t("shop.acct"), pick));
    dlg.appendChild(el("p", "muted", t("fs.what")));
    var brandWrap = el("div");
    dlg.appendChild(brandWrap);
    var msg = el("p", "shop-msg");
    msg.setAttribute("role", "status");
    dlg.appendChild(msg);
    var list = el("div", "fs-list");
    dlg.appendChild(list);
    var readB = button(t("fs.read"), "btn pri", read);
    var goB = button(t("fs.go"), "btn pri", take);
    goB.hidden = true;
    acts.appendChild(button(t("btn.close"), "btn", function () { dlg.close(); }));
    acts.appendChild(readB);
    acts.appendChild(goB);
    dlg.appendChild(acts);
    showDialog(dlg);
    var got = null;   // { acct, products, sameCur, shopCur, wu, du, plan, boxes }
    function say(text, bad) { msg.textContent = text; msg.className = "shop-msg" + (bad ? " bad" : ""); }
    function ok(x) { return x && x.status >= 200 && x.status < 300; }
    function read() {
      var acct = pick.value, products = [];
      readB.disabled = true; goB.hidden = true; list.textContent = ""; brandWrap.textContent = "";
      say(t("fs.reading", { n: 0 }));
      function call(reqs) {
        return Lk.call(acct, reqs).then(function (res) {
          var c = Lk.statusCode(res[0]);
          if (c) throw { code: c };
          return res;
        });
      }
      function pages(page) {
        var reqs = [];
        for (var i = 0; i < 3; i++) reqs.push({ m: "GET", path: "/products?per_page=100&page=" + (page + i) + "&orderby=id&order=asc&type=simple" });
        return call(reqs).then(function (res) {
          var done = false;
          res.forEach(function (x) { if (done) return; var l = ok(x) && Array.isArray(x.data) ? x.data : []; products = products.concat(l); if (l.length < 100) done = true; });
          say(t("fs.reading", { n: products.length }));
          if (!done && products.length < 5000) return pages(page + 3);
        });
      }
      call([
        { m: "GET", path: "/data/currencies/current" },
        { m: "GET", path: "/settings/products/woocommerce_weight_unit" },
        { m: "GET", path: "/settings/products/woocommerce_dimension_unit" }
      ]).then(function (res) {
        var shopCur = res[0].data && typeof res[0].data.code === "string" ? res[0].data.code : "";
        got = { acct: acct, shopCur: shopCur, sameCur: !shopCur || shopCur === data.set.cur,
                wu: ok(res[1]) && res[1].data ? String(res[1].data.value || "") : "",
                du: ok(res[2]) && res[2].data ? String(res[2].data.value || "") : "" };
        return pages(1);
      }).then(function () {
        got.products = products;
        readB.disabled = false;
        brands();
        show();
      }).catch(function (e) {
        readB.disabled = false;
        var k = "shop.err." + ((e && e.code) || "bad");
        say(t(k) === k ? t("shop.err.bad") : t(k), true);
      });
    }
    // the brands the books carry; the one named like the publisher first
    function brands() {
      var by = {}, own = [data.set.imp].concat(String(data.set.own || "").split(",")).map(function (x) { return C.fold(String(x || "").trim()); }).filter(Boolean);
      got.products.forEach(function (p) {
        (p && Array.isArray(p.brands) ? p.brands : []).forEach(function (b) {
          if (!b || typeof b.id !== "number" || !(b.id > 0)) return;
          if (!by[b.id]) by[b.id] = { id: b.id, name: String(b.name || b.id).slice(0, 80), n: 0 };
          by[b.id].n++;
        });
      });
      var ls = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n; });
      if (!ls.length) { got.brand = 0; return; }
      var keep = fsBrandOf(got.acct), mine = ls.filter(function (b) { return own.indexOf(C.fold(b.name)) >= 0; })[0];
      got.brand = keep === 0 || by[keep] ? keep : mine ? mine.id : 0;
      var s = select([["0", t("fs.allBrands")]].concat(ls.map(function (b) { return [String(b.id), b.name + " · " + b.n]; })), String(got.brand));
      s.addEventListener("change", function () { got.brand = Number(s.value) || 0; fsKeepBrand(got.acct, got.brand); show(); });
      brandWrap.appendChild(field(t("fs.brand"), s));
    }
    function show() {
      list.textContent = "";
      var plan = C.fromShop(data, got.products, { acct: got.acct, brand: got.brand, sameCur: got.sameCur, wu: got.wu, du: got.du });
      got.plan = plan; got.boxes = [];
      var note = t("fs.skip", { brand: plan.skip.brand, feed: plan.skip.feed, isbn: plan.skip.noIsbn });
      if (!got.sameCur) note += " " + t("fs.cur", { shop: got.shopCur, mine: data.set.cur });
      say(plan.upd.length || plan.add.length ? note : t("fs.none") + " " + note);
      function box(label, on, rec) {
        var c = input("checkbox", "");
        c.checked = on;
        var l = el("label", "check");
        l.appendChild(c);
        l.appendChild(el("span", "", label));
        got.boxes.push({ c: c, rec: rec });
        return l;
      }
      function val(k, v) { return k === "price" ? (v ? money(v) : "–") : v ? String(v) : "–"; }
      if (plan.upd.length) {
        list.appendChild(el("h4", "", t("fs.upd")));
        plan.upd.forEach(function (u) {
          var tt = C.find(data, "titles", u.ti), f = tt && tt.fmts.filter(function (x) { return x.id === u.f; })[0];
          if (!tt || !f) return;
          var g = el("div", "fs-row");
          g.appendChild(el("p", "fs-name", tt.t + (tt.fmts.length > 1 ? " · " + t("fmt." + f.k) : "")));
          u.ch.forEach(function (c) {
            var label = c.k === "wp" ? t("fs.k.wp", { now: c.now }) : c.k === "by" ? t("fs.k.by", { now: c.now })
              : c.k === "blurb" ? t("fs.k.blurb") + ": " + c.now.slice(0, 80) + (c.now.length > 80 ? "…" : "")
              : t("fs.k." + c.k) + ": " + val(c.k, c.was) + " → " + val(c.k, c.now);
            g.appendChild(box(label, true, { ti: u.ti, f: u.f, k: c.k }));
          });
          list.appendChild(g);
        });
      }
      if (plan.add.length) {
        list.appendChild(el("h4", "", t("fs.add")));
        list.appendChild(el("p", "muted", t("fs.addHint")));
        plan.add.forEach(function (a) {
          list.appendChild(box(a.name + " · " + C.hyphen(a.isbn) + (a.price ? " · " + money(a.price) : ""), false, { add: a }));
        });
      }
      goB.hidden = !(plan.upd.length || plan.add.length);
    }
    function take() {
      if (!got || !got.plan) return;
      var picks = {}, adds = [], n = 0;
      got.boxes.forEach(function (b) {
        if (!b.c.checked) return;
        if (b.rec.add) { adds.push(b.rec.add); return; }
        var key = b.rec.ti + "|" + b.rec.f;
        (picks[key] = picks[key] || { ti: b.rec.ti, f: b.rec.f, ks: [] }).ks.push(b.rec.k);
        n++;
      });
      flushEdits();
      var before = data.titles.length;
      var next = C.applyShop(data, got.plan, Object.keys(picks).map(function (k) { return picks[k]; }), adds, got.acct, C.uid, Date.now());
      if (next !== data) commit(next);
      show();
      say(t("fs.done", { n: n, a: Math.max(0, data.titles.length - before) }));
    }
  }

  // ---------- 6d. Cost & result (wave P15) ----------
  // Read from the shop when the tab or a title's section is first shown
  // in this opening of Publishing, and on "Read again" (all read only,
  // costs.js): Production Ledger's report per product (1.1+: the real
  // result, shared costs and VAT included), its records (each cost's
  // supplier and invoice), Revenue Splitter's splits (who gets a share).
  // Kept in memory only: the shop is where these figures live, so
  // nothing of them is synced or stored here.
  var CO = window.OrosPublishCosts;
  var COST_PERS = ["all", "year", "last"];
  var costPer = "all";
  var costHist = false;   // «With historical costs» (Production Ledger 1.4+), this opening only
  var costView = "own";   // «Me personally» | «Whole project» (co-production), this opening only
  function costEmpty(acct) {
    return { acct: acct || "", at: 0, recs: null, start: "", rs: null, rep: null, repErr: "", ana: null, anaErr: "", sku: {}, busy: false,
             err: "", errP: null, rsErr: false, skuErr: false };
  }
  var costS = costEmpty("");
  function costAccts() {
    var Lk = links();
    try { return Lk ? Lk.list("woo") : []; } catch (e) { return []; }
  }
  // The shop chosen here, else the one most formats were sent to, else the first.
  function costAcct() {
    var list = costAccts();
    if (!list.length) return null;
    var want = costS.acct;
    if (!want) {
      var n = {};
      data.titles.forEach(function (tt) { tt.fmts.forEach(function (f) { if (f.wp) n[f.wp.a] = (n[f.wp.a] || 0) + 1; }); });
      want = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || "";
    }
    return list.filter(function (a) { return a.id === want; })[0] || list[0];
  }
  function costRefresh() {
    if (view.name === "cost") renderCost();
    else if (view.name === "title") renderCostSec();
  }
  function costAsk(a) {
    var Lk = links();
    return function (req) {
      return Lk.call(a.id, [req]).then(function (res) {
        var code = Lk.statusCode(res && res[0]);
        if (code) { var e = new Error(code); e.code = code === "notfound" ? "nopl" : code; throw e; }
        return res[0].data;
      });
    };
  }
  function costSpan() {
    var y = todayYmd().slice(0, 4);
    if (costPer === "year") return [y + "-01-01", todayYmd()];
    if (costPer === "last") return [(+y - 1) + "-01-01", (+y - 1) + "-12-31"];
    return ["", todayYmd()];
  }
  // The ledger's report for the chosen period (Production Ledger 1.1+).
  function costReport(a) {
    var sp = costSpan();
    return costAsk(a)(CO.repReq(sp[0], sp[1])).then(function (j) {
      if (!CO.okRep(j)) throw { code: "norep" };
      if (j.currency && j.currency !== data.set.cur) throw { code: "cur" };
      return j;
    });
  }
  // Production Ledger 1.3+: the title analysis for the same period (optional)
  function costAna(a) {
    var sp = costSpan();
    return costAsk(a)(CO.anaReq(sp[0], sp[1])).then(function (j) {
      if (!CO.okAna(j)) throw { code: "noana" };
      return j;
    });
  }
  function costRead(a) {
    var Lk = links();
    if (!Lk || !a || costS.busy) return;
    costS = costEmpty(a.id);
    costS.busy = true;
    costRefresh();
    var ask = costAsk(a), today = todayYmd(), got = null, st = costS;
    CO.read(ask, today, data.set.cur).then(function (g) {
      got = g;
      // the splits are optional: a shop without Revenue Splitter still shows
      var rsP = ask(CO.rsReq(g.start, today)).then(function (j) {
        if (j && Array.isArray(j.products)) return j;
        st.rsErr = true; return null;
      }, function () { st.rsErr = true; return null; });
      var repP = costReport(a).then(null, function (e) { st.repErr = e && e.code === "cur" ? "cur" : "norep"; return null; });
      var anaP = costAna(a).then(null, function () { st.anaErr = "noana"; return null; });
      // products no format points at: their SKU, ten at a time
      var ids = CO.unknownPids(g.recs, data, a.id), sku = {};
      var chain = Promise.resolve();
      for (var i = 0; i < ids.length; i += 10) {
        (function (part) {
          chain = chain.then(function () {
            return Lk.call(a.id, part.map(function (p) { return { m: "GET", path: "/products/" + p }; })).then(function (res) {
              var datas = (res || []).map(function (r) { return Lk.statusCode(r) ? null : r.data; });
              if (datas.some(function (d) { return !d; })) st.skuErr = true;
              Object.assign(sku, CO.skuMap(part, datas));
            });
          });
        })(ids.slice(i, i + 10));
      }
      var skuP = chain.then(function () { return sku; }, function () { st.skuErr = true; return sku; });
      return Promise.all([rsP, repP, skuP, anaP]);
    }).then(function (x) {
      if (costS !== st) return;
      st.recs = got.recs; st.start = got.start; st.rs = x[0]; st.rep = x[1]; st.sku = x[2]; st.ana = x[3];
      st.at = Date.now(); st.busy = false;
      costRefresh();
    }).catch(function (e) {
      if (costS !== st) return;
      st.busy = false; st.recs = null;
      st.err = (e && e.code) || "other"; st.errP = (e && e.params) || null;
      costRefresh();
    });
  }
  // Another period: only the report is read again.
  function costPeriod(a, per) {
    costPer = per;
    if (!costS.at || costS.repErr) { costRefresh(); return; }
    var st = costS;
    st.busy = true;
    costRefresh();
    Promise.all([
      costReport(a).then(function (j) { st.rep = j; st.repErr = ""; }, function (e) { st.rep = null; st.repErr = e && e.code === "cur" ? "cur" : "norep"; }),
      costAna(a).then(function (j) { st.ana = j; st.anaErr = ""; }, function () { st.ana = null; st.anaErr = "noana"; })
    ]).then(function () { st.busy = false; if (costS === st) costRefresh(); });
  }
  function cents(c) { return money(Math.round(c) / 100); }
  // The head both views share: the shop, the period, when read, a button;
  // null = can't read at all.
  function costHead(box) {
    if (!links()) { box.appendChild(el("p", "muted", t("cost.noShell"))); return null; }
    var list = costAccts();
    if (!list.length) {
      box.appendChild(el("p", "muted", t("cost.none")));
      box.appendChild(button(t("cost.open"), "btn small", function () { openAt("settings", "services"); }));
      return null;
    }
    var a = costAcct();
    var row = el("div", "send-row cost-head");
    if (list.length > 1) {
      var pick = select(list.map(function (x) { return [x.id, x.name || x.site || x.id]; }), a.id);
      pick.setAttribute("aria-label", t("cost.acct"));
      pick.disabled = costS.busy;
      pick.addEventListener("change", function () {
        var nx = list.filter(function (x) { return x.id === pick.value; })[0];
        if (nx) costRead(nx);
      });
      row.appendChild(pick);
    }
    var per = select(COST_PERS.map(function (p) { return [p, t("cost.per." + p)]; }), costPer);
    per.setAttribute("aria-label", t("cost.per"));
    per.disabled = costS.busy || !!costS.repErr;
    per.addEventListener("change", function () { costPeriod(a, per.value); });
    row.appendChild(per);
    if (costS.rep) {
      var vw = select(CO.VIEWS.map(function (v) { return [v, t("cost.view." + v)]; }), costView);
      vw.setAttribute("aria-label", t("cost.view"));
      vw.disabled = costS.busy;
      vw.addEventListener("change", function () { costView = vw.value; costRefresh(); });
      row.appendChild(vw);
    }
    if (costS.rep && CO.hasHist(costS.rep)) {
      var hc = input("checkbox", "");
      hc.checked = costHist;
      hc.disabled = costS.busy;
      hc.addEventListener("change", function () { costHist = hc.checked; costRefresh(); });
      var hl = el("label", "check");
      hl.appendChild(hc);
      hl.appendChild(el("span", "", t("cost.hist")));
      row.appendChild(hl);
    }
    var go = button(costS.at ? t("cost.again") : t("cost.read"), "btn small", function () { costRead(a); });
    go.disabled = costS.busy;
    row.appendChild(go);
    box.appendChild(row);
    var st = el("p", "muted small cost-st");
    st.setAttribute("role", "status");
    if (costS.busy) st.textContent = t("cost.reading");
    else if (costS.err) {
      var k = "cost.err." + costS.err;
      st.textContent = t(k) === k ? t("cost.err.other") : t(k, costS.errP || {});
      st.className = "cost-st bad";
    } else if (costS.at) {
      var when = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" }).format(new Date(costS.at));
      st.textContent = t("cost.readAt", { when: when, shop: a.name || a.site || a.id });
    }
    box.appendChild(st);
    // first showing in this opening: read by itself (a read, nothing written)
    if (!costS.busy && !costS.at && !costS.err && costS.acct !== a.id) setTimeout(function () { costRead(a); }, 0);
    return a;
  }
  function costNotes(box, full) {
    if (costS.repErr) box.appendChild(el("p", "cost-st bad", t(costS.repErr === "cur" ? "cost.repCur" : "cost.noRep")));
    if (costS.rsErr && !full) box.appendChild(el("p", "muted small", t("cost.rsErr")));
    if (costS.skuErr) box.appendChild(el("p", "muted small", t("cost.skuErr")));
    box.appendChild(el("p", "muted small", t(full ? "cost.how" : "cost.left")));
    if (costS.rep && !CO.hasHist(costS.rep)) box.appendChild(el("p", "muted small", t("cost.histOld")));
    else if (costHist && costS.rep) box.appendChild(el("p", "muted small", t("cost.histHint")));
    if (costS.rep && costView === "total") box.appendChild(el("p", "muted small", t("cost.totalHint")));
  }
  function sumLine(dl, label, c, cls) {
    var r = el("div", "cost-line" + (cls ? " " + cls : ""));
    r.appendChild(el("span", "", label));
    r.appendChild(el("span", "cost-amt", cents(c)));
    dl.appendChild(r);
    return r;
  }
  function costDetail(r) {
    var bits = [r.d ? fmtDate(r.d) : "", r.sup, r.inv ? t("cost.inv", { n: r.inv }) : "", r.note].filter(Boolean);
    var li = el("li", "cost-row");
    li.appendChild(el("span", "", bits.join(" · ")));
    li.appendChild(el("span", "cost-amt", cents(r.a)));
    return li;
  }
  function costCat(box, label, a, rows) {
    if (!rows || !rows.length) { var ul0 = el("ul", "cost-list"); ul0.appendChild(costDetail({ sup: label, a: a })); box.appendChild(ul0); return; }
    var d = el("details", "cost-cat");
    var s = el("summary");
    s.appendChild(el("span", "", label));
    s.appendChild(el("span", "cost-amt", cents(a)));
    d.appendChild(s);
    var ul = el("ul", "cost-list");
    rows.forEach(function (r) { ul.appendChild(costDetail(r)); });
    d.appendChild(ul);
    box.appendChild(d);
  }

  // A title's section (its editor)
  function renderCostSec() {
    var box = $("ed-cost"), tt = currentTitle();
    if (!box || !tt) return;
    box.textContent = "";
    box.appendChild(el("h3", "", t("cost.sec")));
    var a = costHead(box);
    if (!a || !costS.recs || costS.acct !== a.id) return;
    var pids = CO.pidsOf(tt, a.id, costS.sku);
    if (!Object.keys(pids).length) { box.appendChild(el("p", "muted", t("cost.noFmt"))); return; }
    if (costS.rep) costFull(box, CO.titleReport(costS.rep, costS.recs, costS.rs, tt, pids, data.set, costHist, costView));
    else costDirect(box, CO.forTitle(costS.recs, pids, costS.rs, data.set));
    anaSec(box, a, tt, pids);
  }
  // With the ledger's report: the whole picture
  function costFull(box, f) {
    if (!f.any) { box.appendChild(el("p", "muted", t("cost.nothing"))); costNotes(box, true); return; }
    var sum = el("div", "cost-sum");
    sumLine(sum, t("cost.inc"), f.incA);
    sumLine(sum, t("cost.costs"), -f.costA);
    sumLine(sum, t("cost.net"), f.net, f.net < 0 ? "neg tot" : "tot");
    box.appendChild(sum);
    var bits = [t("cost.span", { from: fmtDate(f.from), to: fmtDate(f.to) })];
    if (costPer !== "all" || f.since !== f.net) bits.push(t("cost.since", { v: cents(f.since) }));
    if (f.be) bits.push(t("cost.be", { n: f.be }));
    if (f.cofund && f.view === "own") bits.push(t("cost.cofundOwn", { v: cents(f.cofund) }));
    box.appendChild(el("p", "muted small", bits.join(" ")));

    box.appendChild(el("h4", "", t("cost.inc")));
    var ui = el("ul", "cost-list");
    if (f.inc.sales.a || f.inc.sales.q) ui.appendChild(costDetail({ sup: t("cost.sales", { n: f.inc.sales.q }), a: f.inc.sales.a }));
    if (f.inc.trade.a || f.inc.trade.q) ui.appendChild(costDetail({ sup: t("cost.trade", { n: f.inc.trade.q }), a: f.inc.trade.a }));
    box.appendChild(ui);
    if (f.inc.offsite.a) costCat(box, t("cost.offsite"), f.inc.offsite.a, f.inc.offsite.rows);
    if (f.inc.ship) { var us = el("ul", "cost-list"); us.appendChild(costDetail({ sup: t("cost.shipIn"), a: f.inc.ship })); box.appendChild(us); }

    box.appendChild(el("h4", "", t("cost.costs")));
    f.costs.forEach(function (c) { costCat(box, t("cost.cat." + c.cat), c.a, c.rows); });
    var uo = el("ul", "cost-list");
    if (f.shared.ship) uo.appendChild(costDetail({ sup: t("cost.shipOut"), a: f.shared.ship }));
    if (f.shared.cons) uo.appendChild(costDetail({ sup: t("cost.cons"), a: f.shared.cons }));
    if (f.shared.fees) uo.appendChild(costDetail({ sup: t("cost.fees"), a: f.shared.fees }));
    if (f.creators && f.view !== "total") uo.appendChild(costDetail({ sup: t("cost.creators"), a: f.creators }));
    if (f.cofund) uo.appendChild(costDetail({ sup: t("cost.cofund"), a: f.view === "total" ? f.cofund : -f.cofund }));
    if (f.roy && f.view !== "total") f.roy.lines.forEach(function (r) {
      uo.appendChild(costDetail({ sup: t("cost.roy", { n: r.n, pct: String(r.pct).replace(".", LANG === "en" ? "." : ",") }) + (r.adv > r.earned ? " · " + t("cost.adv") : ""), a: r.a }));
    });
    box.appendChild(uo);
    if (f.hist && f.hist.costs.length) {
      box.appendChild(el("h4", "", t("cost.histSec")));
      var uh = el("ul", "cost-list");
      f.hist.costs.forEach(function (c) { uh.appendChild(costDetail({ sup: t("cost.cat." + c.cat), a: c.a })); });
      box.appendChild(uh);
    }
    if (!f.costs.length && !uo.children.length && !(f.hist && f.hist.a)) box.appendChild(el("p", "muted small", t("cost.noCosts")));
    if (f.roy && f.view !== "total") box.appendChild(el("p", "muted small", t("cost.royHint")));

    if (f.shares.length) {
      var d = el("details", "cost-cat");
      d.appendChild(el("summary", "", t("cost.who")));
      var ul = el("ul", "cost-list");
      f.shares.forEach(function (x) { ul.appendChild(costDetail({ sup: x.n + (x.own ? " (" + t("cost.own") + ")" : ""), a: x.a })); });
      d.appendChild(ul);
      if (f.rsSince) d.appendChild(el("p", "muted small", t("cost.sharesHint", { d: fmtDate(f.rsSince) })));
      box.appendChild(d);
    }

    box.appendChild(el("h4", "", t("cost.vat")));
    var uv = el("ul", "cost-list");
    uv.appendChild(costDetail({ sup: t("cost.vatOut"), a: f.vat.out }));
    uv.appendChild(costDetail({ sup: t("cost.vatIn"), a: f.vat["in"] }));
    uv.appendChild(costDetail({ sup: t("cost.vatDue"), a: f.vat.due }));
    box.appendChild(uv);
    box.appendChild(el("p", "muted small", t("cost.vatHint")));
    costNotes(box, true);
  }
  // Without it (Production Ledger 1.0): direct costs and sales only
  function costDirect(box, f) {
    if (!f.any) { box.appendChild(el("p", "muted", t("cost.nothing"))); costNotes(box, false); return; }
    var sum = el("div", "cost-sum");
    sumLine(sum, t("cost.inc"), f.incA);
    sumLine(sum, t("cost.costs"), -f.costA);
    if (f.shares.length) sumLine(sum, t("cost.shares"), -f.shareA);
    sumLine(sum, t("cost.net"), f.net, f.net < 0 ? "neg tot" : "tot");
    box.appendChild(sum);
    if (f.first) box.appendChild(el("p", "muted small", t("cost.span", { from: fmtDate(f.first), to: fmtDate(f.last) })));
    box.appendChild(el("h4", "", t("cost.inc")));
    var ui = el("ul", "cost-list");
    if (f.inc.sales.a || f.inc.sales.q) ui.appendChild(costDetail({ sup: t("cost.sales", { n: f.inc.sales.q }), a: f.inc.sales.a }));
    if (f.inc.trade.a || f.inc.trade.q) ui.appendChild(costDetail({ sup: t("cost.trade", { n: f.inc.trade.q }), a: f.inc.trade.a }));
    box.appendChild(ui);
    if (f.inc.offsite.a) costCat(box, t("cost.offsite"), f.inc.offsite.a, f.inc.offsite.rows);
    if (f.costs.length) {
      box.appendChild(el("h4", "", t("cost.costs")));
      f.costs.forEach(function (c) { costCat(box, t("cost.cat." + c.cat), c.a, c.rows); });
    }
    if (f.shares.length) {
      box.appendChild(el("h4", "", t("cost.shares")));
      var us = el("ul", "cost-list");
      f.shares.forEach(function (x) { us.appendChild(costDetail({ sup: x.n + (x.own ? " (" + t("cost.own") + ")" : ""), a: x.a })); });
      box.appendChild(us);
      if (f.rsSince) box.appendChild(el("p", "muted small", t("cost.sharesHint", { d: fmtDate(f.rsSince) })));
    }
    costNotes(box, false);
  }

  // ---------- 6e. Title analysis (wave P16, Production Ledger 1.3+) ----------
  // Read with Cost & result (same period): copies per sales channel and
  // per delivery method, free copies and where they went, consignments,
  // promotion cost per material, the material price list. Three writes
  // go back to the ledger (its typed routes): the promotion package on
  // a title, a sale at an event, a new dated price. Each is first sent
  // as a dry run, shown, and written only on «Confirm». Nothing is kept
  // here: the shop holds it, and the next reading shows it.
  var anaW = { busy: false, msg: "", bad: false, prev: null, kind: "" };
  function anaCall(a, req) {
    return costAsk(a)(req);
  }
  function anaMsg(box) {
    if (!anaW.msg) return;
    var p = el("p", "cost-st" + (anaW.bad ? " bad" : " muted small"), anaW.msg);
    p.setAttribute("role", "status");
    box.appendChild(p);
  }
  function anaFail(e) {
    anaW.busy = false; anaW.prev = null;
    anaW.msg = t("ana.fail", { why: (e && e.code) || "other" }); anaW.bad = true;
    costRefresh();
  }
  // dry run → preview → confirm → write → read again
  function anaWrite(a, kind, req, done) {
    anaW.busy = true; anaW.msg = ""; anaW.bad = false;
    costRefresh();
    anaCall(a, req).then(function (j) {
      anaW.busy = false;
      if (req.body.dry_run) { anaW.prev = { kind: kind, req: req, res: j, done: done }; costRefresh(); return; }
      anaW.prev = null;
      anaW.msg = done(j); anaW.bad = false;
      costAna(a).then(function (x) { costS.ana = x; costS.anaErr = ""; }, function () {}).then(costRefresh);
    }).catch(anaFail);
  }
  function anaConfirm(box, a, kind, text) {
    if (!anaW.prev || anaW.prev.kind !== kind) return;
    var w = el("div", "send-row");
    w.appendChild(el("span", "", text));
    var req = anaW.prev.req, done = anaW.prev.done;
    var ok = button(t("ana.confirm"), "btn small primary", function () {
      var body = Object.assign({}, req.body);
      if (Object.prototype.hasOwnProperty.call(body, "dry_run")) body.dry_run = false;
      anaWrite(a, kind, { m: "POST", path: req.path, body: body }, done);
    });
    ok.disabled = anaW.busy;
    w.appendChild(ok);
    w.appendChild(button(t("ana.cancel"), "btn small", function () { anaW.prev = null; costRefresh(); }));
    box.appendChild(w);
  }
  function anaTable(box, head, rows) {
    var wrap = el("div", "cost-wrap");
    var tb = el("table", "cost-tbl");
    var tr = el("tr");
    head.forEach(function (h) { var c = el("th", h[1] || "", h[0]); c.scope = "col"; tr.appendChild(c); });
    var th = el("thead"); th.appendChild(tr); tb.appendChild(th);
    var body = el("tbody");
    rows.forEach(function (r) {
      var x = el("tr");
      r.forEach(function (v, i) { x.appendChild(el("td", head[i][1] || "", v)); });
      body.appendChild(x);
    });
    tb.appendChild(body);
    wrap.appendChild(tb);
    box.appendChild(wrap);
  }
  function num(n) { return new Intl.NumberFormat(LOCALE).format(n); }
  function pct(v) { return (v > 0 ? "+" : "") + String(v).replace(".", LANG === "en" ? "." : ",") + "%"; }
  function anaKey(pre, k) { var x = t(pre + k); return x === pre + k ? k : x; }

  // A title's section: under Cost & result
  function anaSec(box, a, tt, pids) {
    if (costS.anaErr || !costS.ana) {
      if (costS.anaErr) box.appendChild(el("p", "muted small", t("ana.none")));
      return;
    }
    var f = CO.anaSum(costS.ana, pids);
    box.appendChild(el("h4", "", t("ana.sec")));
    if (!f.any) box.appendChild(el("p", "muted", t("cost.nothing")));
    else {
      var bits = [t("ana.sold", { n: num(f.sold), v: cents(f.rev) })];
      if (f.free) bits.push(t("ana.free", { n: num(f.free) }));
      if (f.stock !== null) bits.push(t("ana.stock", { n: num(f.stock) }));
      box.appendChild(el("p", "", bits.join(" · ")));
      if (f.channels.length) {
        box.appendChild(el("h5", "", t("ana.ch")));
        anaTable(box, [[t("ana.col.ch")], [t("ana.col.q"), "num"], [t("ana.col.net"), "num"]],
          f.channels.map(function (c) { return [anaKey("ana.ch.", c.key), num(c.q), c.a ? cents(c.a) : ""]; }));
      }
      if (f.events.length) {
        box.appendChild(el("p", "muted small", t("ana.events") + " " + f.events.map(function (e) { return e.n + " (" + num(e.q) + ")"; }).join(", ")));
      }
      if (f.delivery.length) {
        box.appendChild(el("h5", "", t("ana.dl")));
        anaTable(box, [[t("ana.col.dl")], [t("ana.col.q"), "num"]],
          f.delivery.map(function (d) { return [anaKey("ana.dl.", d.key), num(d.q)]; }));
        box.appendChild(el("p", "muted small", t("ana.dlHint")));
      }
      if (f.stores.length) {
        box.appendChild(el("h5", "", t("ana.stores")));
        anaTable(box, [[t("ana.col.store")], [t("ana.col.given"), "num"], [t("ana.col.sold"), "num"], [t("ana.col.ret"), "num"], [t("ana.col.shelf"), "num"], [t("ana.col.owed"), "num"]],
          f.stores.map(function (x) { return [x.n, num(x.given), num(x.sold), num(x.ret), num(x.shelf), cents(x.owed)]; }));
      }
      if (f.freeList.length) {
        var d = el("details", "cost-cat");
        var su = el("summary");
        su.appendChild(el("span", "", t("ana.freeWhere")));
        su.appendChild(el("span", "cost-amt", num(f.free)));
        d.appendChild(su);
        var ul = el("ul", "cost-list");
        f.freeList.forEach(function (x) {
          var li = el("li", "cost-row");
          li.appendChild(el("span", "", [x.d ? fmtDate(x.d) : "", anaKey("ana.ft.", x.type), x.to || x.ben].filter(Boolean).join(" · ")));
          li.appendChild(el("span", "cost-amt", num(x.q)));
          ul.appendChild(li);
        });
        d.appendChild(ul);
        d.appendChild(el("p", "muted small", t("ana.freeHint")));
        box.appendChild(d);
      }
    }
    // promotion per material
    box.appendChild(el("h5", "", t("ana.promo")));
    if (!f.promo.length) box.appendChild(el("p", "muted small", t("ana.noPromo")));
    else {
      anaTable(box, [[t("ana.col.item")], [t("ana.col.q"), "num"], [t("ana.col.net"), "num"], [t("ana.col.vat"), "num"]],
        f.promo.map(function (l) { return [l.item === "_other" ? t("ana.other") : l.label, num(l.q), cents(l.net), cents(l.vat)]; })
          .concat([[t("cost.total"), "", cents(f.promoNet), cents(f.promoVat)]]));
    }
    var pk = CO.pkg(costS.ana);
    var main = Object.keys(pids).map(Number).sort(function (x, y) { return x - y; })[0];
    if (pk && main) {
      var row = el("div", "send-row");
      var day = input("date", todayYmd(), { "aria-label": t("ana.day") });
      row.appendChild(field(t("ana.day"), day));
      var go = button(t("ana.apply", { v: cents(pk.gross) }), "btn small", function () {
        var b = CO.promoBody(main, day.value, true);
        if (!b) { anaW.msg = t("ana.badDay"); anaW.bad = true; costRefresh(); return; }
        anaWrite(a, "promo", { m: "POST", path: "/pl/promo-apply", body: b }, promoDone);
      });
      go.disabled = anaW.busy;
      row.appendChild(go);
      box.appendChild(row);
      if (anaW.prev && anaW.prev.kind === "promo" && anaW.prev.req.body.product_id === main) {
        var r = anaW.prev.res || {};
        anaW.prev.done = promoDone;
        var n = Array.isArray(r.lines) ? r.lines.length : 0;
        anaConfirm(box, a, "promo", n ? t("ana.promoPrev", { n: n, v: cents(Math.round((r.gross || 0) * 100)) }) : t("ana.promoNone"));
      }
    }
    // a sale at an event, of this title
    if (main) anaSale(box, a, main);
    anaMsg(box);
  }
  function promoDone(j) {
    var n = j && Array.isArray(j.lines) ? j.lines.length : 0;
    return n ? t("ana.promoDone", { n: n, v: cents(Math.round(((j && j.gross) || 0) * 100)) }) : t("ana.promoNone");
  }
  function saleDone(j) { return t("ana.saleDone", { n: (j && j.order) || "?", v: money((j && j.total) || 0) }); }
  function anaSale(box, a, main) {
    var d = el("details", "cost-cat");
    d.appendChild(el("summary", "", t("ana.sale")));
    d.open = !!(anaW.prev && anaW.prev.kind === "sale" && anaW.prev.req.body.lines[0].product_id === main);
    var g = el("div", "send-row");
    var ev = input("text", "", { maxlength: "120" });
    var day = input("date", todayYmd());
    var qty = input("number", "1", { min: "1", max: "999", step: "1" });
    var pr = input("text", "", { inputmode: "decimal", placeholder: t("ana.priceShop") });
    var pay = select([["cash", t("ana.cash")], ["card", t("ana.card")]], "cash");
    var note = input("text", "", { maxlength: "300" });
    if (d.open) {
      var pb = anaW.prev.req.body;
      ev.value = pb.event; day.value = pb.date; qty.value = String(pb.lines[0].qty); pr.value = pb.lines[0].price || "";
      pay.value = pb.payment; note.value = pb.note || "";
    }
    g.appendChild(field(t("ana.event"), ev));
    g.appendChild(field(t("ana.day"), day));
    g.appendChild(field(t("ana.qty"), qty));
    g.appendChild(field(t("ana.price"), pr));
    g.appendChild(field(t("ana.pay"), pay));
    g.appendChild(field(t("ana.note"), note));
    d.appendChild(g);
    var go = button(t("ana.saleGo"), "btn small", function () {
      var b = CO.saleBody({ date: day.value, event: ev.value, payment: pay.value, note: note.value, dry_run: true,
                            lines: [{ product_id: main, qty: Math.floor(+qty.value), price: pr.value.trim() }] });
      if (!b || day.value > todayYmd()) { anaW.msg = t("ana.badSale"); anaW.bad = true; costRefresh(); return; }
      anaWrite(a, "sale", { m: "POST", path: "/pl/event-sale", body: b }, saleDone);
    });
    go.disabled = anaW.busy;
    d.appendChild(go);
    if (anaW.prev && anaW.prev.kind === "sale" && anaW.prev.req.body.lines[0].product_id === main) {
      var r = anaW.prev.res || {};
      anaW.prev.done = saleDone;
      anaConfirm(d, a, "sale", t("ana.salePrev", { e: r.event || "", v: money(r.total || 0) }));
    }
    d.appendChild(el("p", "muted small", t("ana.saleHint")));
    box.appendChild(d);
  }

  // The tab: promotion cost per material and year, and the price list
  function anaTab(box, a) {
    if (!costS.ana) return;
    box.appendChild(el("h3", "", t("ana.rates")));
    var mats = Array.isArray(costS.ana.materials) ? costS.ana.materials : [];
    if (mats.length) {
      box.appendChild(el("h4", "", t("ana.mats")));
      anaTable(box, [[t("ana.col.item")], [t("ana.col.year")], [t("ana.col.q"), "num"], [t("ana.col.net"), "num"], [t("ana.col.unit"), "num"]],
        mats.reduce(function (out, m) {
          (Array.isArray(m && m.years) ? m.years : []).forEach(function (y) {
            out.push([String(m.label || m.item || ""), String(y.year || ""), num(+y.qty || 0), money(+y.net || 0),
                      typeof y.unit === "number" ? money(y.unit) : ""]);
          });
          return out;
        }, []));
    }
    var list = CO.rates(costS.ana);
    list.forEach(function (it) {
      var d = el("details", "cost-cat");
      var su = el("summary");
      su.appendChild(el("span", "", it.label + (it.inPkg ? " · " + t("ana.inPkg", { n: it.inPkg }) : "")));
      su.appendChild(el("span", "cost-amt", it.cur === null ? "" : money(it.cur)));
      d.appendChild(su);
      var ul = el("ul", "cost-list");
      it.vers.slice().reverse().forEach(function (v) {
        var li = el("li", "cost-row");
        li.appendChild(el("span", "", [t("ana.from", { d: fmtDate(v.from) }), v.sup, v.inv ? t("cost.inv", { n: v.inv }) : "",
          t("ana.vatR", { r: String(v.rate) }), v.chg === null ? "" : pct(v.chg), v.note].filter(Boolean).join(" · ")));
        li.appendChild(el("span", "cost-amt", money(v.net)));
        ul.appendChild(li);
      });
      d.appendChild(ul);
      box.appendChild(d);
    });
    var pk = CO.pkg(costS.ana);
    if (pk) box.appendChild(el("p", "muted small", t("ana.pkg", { v: cents(pk.gross), n: cents(pk.net) })));
    // a new dated price, or a new material
    var f = el("details", "cost-cat");
    f.appendChild(el("summary", "", t("ana.newPrice")));
    f.open = !!(anaW.prev && anaW.prev.kind === "rate");
    var g = el("div", "send-row");
    var opts = list.map(function (it) { return [it.key, it.label]; }).concat([["", t("ana.newItem")]]);
    var key = select(opts, opts[0][0]);
    var nk = input("text", "", { maxlength: "40", pattern: "[a-z0-9_]{1,40}" });
    var lab = input("text", "", { maxlength: "80" });
    var from = input("date", todayYmd());
    var net = input("text", "", { inputmode: "decimal" });
    var vat = input("text", "24", { inputmode: "decimal" });
    var sup = input("text", "", { maxlength: "120" });
    var inv = input("text", "", { maxlength: "60" });
    var note = input("text", "", { maxlength: "200" });
    g.appendChild(field(t("ana.col.item"), key));
    var nkF = field(t("ana.key"), nk), labF = field(t("ana.label"), lab);
    g.appendChild(nkF); g.appendChild(labF);
    function sync() { nkF.hidden = labF.hidden = key.value !== ""; }
    key.addEventListener("change", sync); sync();
    g.appendChild(field(t("ana.from0"), from));
    g.appendChild(field(t("ana.net"), net));
    g.appendChild(field(t("ana.vat"), vat));
    g.appendChild(field(t("ana.sup"), sup));
    g.appendChild(field(t("ana.inv"), inv));
    g.appendChild(field(t("ana.note"), note));
    f.appendChild(g);
    var go = button(t("ana.save"), "btn small", function () {
      var b = CO.rateBody({ key: key.value || nk.value, label: key.value ? "" : lab.value, from: from.value, net: net.value,
                            rate: vat.value, supplier: sup.value, invoice: inv.value, note: note.value });
      if (!b || (!key.value && !b.label)) { anaW.msg = t("ana.badRate"); anaW.bad = true; costRefresh(); return; }
      // a price has no dry run on the site: the preview is here
      anaW.prev = { kind: "rate", req: { m: "POST", path: "/pl/rates", body: b }, res: null, done: rateDone };
      anaW.msg = ""; costRefresh();
    });
    go.disabled = anaW.busy;
    f.appendChild(go);
    if (anaW.prev && anaW.prev.kind === "rate") {
      var rb = anaW.prev.req.body;
      anaConfirm(f, a, "rate", t("ana.ratePrev", { k: rb.label || rb.key, d: fmtDate(rb.from), v: money(+rb.net), r: rb.vat_rate }));
    }
    f.appendChild(el("p", "muted small", t("ana.rateHint")));
    box.appendChild(f);
    anaMsg(box);
  }
  function rateDone() { return t("ana.rateDone"); }

  // The tab: every title with figures in the shop
  function renderCost() {
    var sec = $("view-cost");
    sec.textContent = "";
    var box = el("section", "sec cost");
    box.appendChild(el("p", "muted", t("cost.intro")));
    sec.appendChild(box);
    var a = costHead(box);
    if (!a || !costS.recs || costS.acct !== a.id) return;
    var head = [["cost.col.t", ""], ["cost.col.n", "num"], ["cost.inc", "num"], ["cost.costs", "num"], ["cost.net", "num"]];
    var rows, foot = [];
    if (costS.rep) {
      var o = CO.overviewRep(data, a.id, costS.rep, costS.sku, costHist, costView);
      rows = o.rows;
      if (o.other.k) foot.push([t("cost.other", { n: o.other.k }), o.other.n, o.other.inc, o.other.cost, o.other.net]);
      if (o.general) foot.push([t("cost.general"), "", "", o.general, -o.general]);
      foot.push([t("cost.total"), "", "", "", o.total, "tot"]);
    } else {
      rows = CO.overview(data, a.id, costS.recs, costS.rs, costS.sku).map(function (r) {
        return { id: r.id, t: r.t, n: r.n, inc: r.inc, cost: r.cost + r.share, net: r.net };
      });
      var tot = rows.reduce(function (s, r) { return s + r.net; }, 0);
      foot.push([t("cost.total"), "", "", "", tot, "tot"]);
    }
    if (!rows.length) { box.appendChild(el("p", "muted", t("cost.listNone"))); costNotes(box, !!costS.rep); return; }
    var wrap = el("div", "cost-wrap");
    var tb = el("table", "cost-tbl");
    var th = el("tr");
    head.forEach(function (c) { var h = el("th", c[1], t(c[0])); h.scope = "col"; th.appendChild(h); });
    var thead = el("thead");
    thead.appendChild(th);
    tb.appendChild(thead);
    var body = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr");
      var td = el("td");
      td.appendChild(button(r.t, "linkish", function () { openTitle(r.id); }));
      if (r.est) td.appendChild(el("span", "muted small", " *"));
      tr.appendChild(td);
      tr.appendChild(el("td", "num", String(r.n)));
      tr.appendChild(el("td", "num", cents(r.inc)));
      tr.appendChild(el("td", "num", cents(r.cost)));
      tr.appendChild(el("td", "num" + (r.net < 0 ? " neg" : ""), cents(r.net)));
      body.appendChild(tr);
    });
    tb.appendChild(body);
    var tf = el("tfoot");
    foot.forEach(function (f) {
      var fr = el("tr", f[5] || "");
      var fh = el("th", "", f[0]);
      fh.scope = "row";
      fr.appendChild(fh);
      fr.appendChild(el("td", "num", f[1] === "" ? "" : String(f[1])));
      [f[2], f[3], f[4]].forEach(function (v, i) {
        fr.appendChild(el("td", "num" + (i === 2 && v < 0 ? " neg" : ""), v === "" ? "" : cents(v)));
      });
      tf.appendChild(fr);
    });
    tb.appendChild(tf);
    wrap.appendChild(tb);
    box.appendChild(wrap);
    if (rows.some(function (r) { return r.est; })) box.appendChild(el("p", "muted small", "* " + t("cost.royHint")));
    costNotes(box, !!costS.rep);
    anaTab(box, a);
  }

  // ---------- 6c. Royalties (wave P6) ----------
  // Terms live on the title (section Royalties); the tab lists who is
  // paid and the statements issued. A statement is built from Stock's
  // sales (royalty.js), the units can be corrected or typed, and once
  // issued it is a record: printed, e-mailed, added to Budget, paid.
  var RY = window.OrosPublishRoyalty;
  var STOCK_KEY = "oros-stock-data";
  function stockData() {
    try { var d = JSON.parse(localStorage.getItem(STOCK_KEY) || "null"); return d && typeof d === "object" ? d : null; }
    catch (e) { return null; }
  }
  function cents(c, cur) { return money((c || 0) / 100, cur); }
  // A statement row's kind: a book format, or a track / release from a
  // distributor's report (wave M4: k is empty, fb holds what came in).
  function rowKind(r) {
    if (r.k) return t("fmt." + r.k) + (r.isbn ? " · " + C.hyphen(r.isbn, data.blocks) : "");
    return r.isrc ? "ISRC " + C.fmtIsrc(r.isrc) : r.upc ? "UPC/EAN " + r.upc : t("dist.row");
  }
  function writeTerms(roy) {
    writeTitle({ roy: roy });
    renderTerms();
  }
  function renderTerms() {
    var box = $("ed-roy"), tt = currentTitle();
    if (!box || !tt) return;
    box.textContent = "";
    box.appendChild(el("h3", "", t("sec.roy")));
    var roy = tt.roy || [];
    if (!roy.length) box.appendChild(el("p", "muted", t("roy.none")));
    var dl = el("datalist");
    dl.id = "roy-names";
    (tt.ppl || []).forEach(function (p) { var o = el("option"); o.value = p.n; dl.appendChild(o); });
    box.appendChild(dl);
    function patch(id, p) {
      var cur = currentTitle();
      if (!cur) return;
      writeTitle({ roy: (cur.roy || []).map(function (x) { return x.id === id ? Object.assign({}, x, p) : x; }) });
    }
    roy.forEach(function (r) {
      var row = el("div", "fmt roy-term");
      var g = el("div", "grid");
      var who = input("text", r.n, { maxlength: "120", list: "roy-names" });
      who.addEventListener("change", function () { if (who.value.trim()) patch(r.id, { n: who.value.trim() }); });
      g.appendChild(field(t("roy.who"), who));
      var pct = input("text", String(r.pct).replace(".", LANG === "en" ? "." : ","), { inputmode: "decimal", maxlength: "6" });
      pct.addEventListener("change", function () { var v = C.num(pct.value, 0, 100, 2); patch(r.id, { pct: v }); });
      g.appendChild(field(t("roy.pct"), pct));
      var base = select(C.ROY_BASES.map(function (b) { return [b, t("roy.base." + b)]; }), r.base);
      base.addEventListener("change", function () { patch(r.id, { base: base.value }); });
      g.appendChild(field(t("roy.base"), base));
      var k = select([["", t("roy.k.all")]].concat(C.FMT_KINDS.map(function (x) { return [x, t("fmt." + x)]; })), r.k);
      k.addEventListener("change", function () { patch(r.id, { k: k.value }); });
      g.appendChild(field(t("roy.k"), k));
      var adv = input("text", r.adv ? String(r.adv) : "", { inputmode: "decimal", maxlength: "10" });
      adv.addEventListener("change", function () { patch(r.id, { adv: C.num(adv.value, 0, 1e7, 2) }); });
      g.appendChild(field(t("roy.adv", { cur: data.set.cur }), adv));
      row.appendChild(g);
      var ra = el("div", "send-row");
      ra.appendChild(button("📝 " + t("con.btn"), "btn small", function () { flushEdits(); contractToWriter(r.id); }));
      ra.appendChild(button("✕ " + t("roy.del"), "btn small", function () {
        writeTerms((currentTitle().roy || []).filter(function (x) { return x.id !== r.id; }));
      }));
      row.appendChild(ra);
      box.appendChild(row);
    });
    var acts = el("div", "send-row");
    var add = button(t("roy.add"), "btn small", function () {
      var cur = currentTitle();
      if (!cur || (cur.roy || []).length >= C.MAX_ROY) return;
      var a = C.authors(cur)[0] || ((cur.ppl || [])[0] || {}).n || "";
      writeTerms((cur.roy || []).concat([{ id: C.uid(), n: a || "?", pct: 10, base: "list", k: "", adv: 0 }]));
    });
    acts.appendChild(add);
    box.appendChild(acts);
  }

  // ---------- 6e. Contracts (CRM 1.10, CTR-ALL) ----------
  // CRM keeps the contracts (crm/core.js, loaded by index.html): read
  // only here, parsed once per stored string. Every action opens CRM
  // (__orosOpenAt("crm", { ctr, do })), which asks and writes there.
  var CRM_KEY = "oros-crm-data", crmCache = { raw: undefined, data: null };
  function crmData() {
    var K = window.OrosCrmCore, raw = null;
    if (!K) return null;
    try { raw = localStorage.getItem(CRM_KEY); } catch (e) { raw = null; }
    if (raw !== crmCache.raw) {
      crmCache.raw = raw;
      try { var d = raw ? JSON.parse(raw) : null; crmCache.data = d && Array.isArray(d.cust) ? K.norm(d) : null; } catch (e) { crmCache.data = null; }
    }
    return crmCache.data;
  }
  function ctrsOf(tt) {
    var K = window.OrosCrmCore, d = crmData();
    return K && d && d.ctr ? K.ctrForTitle(d, tt, data.titles, todayYmd()) : [];
  }
  function ctrState(r) {
    var k = r.ctr;
    if (r.st === "term") return t("ctr.term", { d: fmtDate(r.x.end) });
    if (r.perp) return t("ctr.perp");
    if (r.st === "ended") return t("ctr.ended", { d: fmtDate(k.to) });
    if (r.st === "soon") return r.days === 0 ? t("ctr.today") : t("ctr.soon", { d: fmtDate(k.to), n: r.days });
    return k.to ? t("ctr.until", { d: fmtDate(k.to) }) : t("ctr.noEnd");
  }
  // The list's badge: the contract that most needs a look
  var CTR_RANK = { ended: 0, soon: 1, on: 2, term: 3 };
  function ctrBadge(tt) {
    var list = ctrsOf(tt).filter(function (r) { return !r.perp; });   // a perpetual digital licence needs no badge
    if (!list.length) return null;
    var r = list.slice().sort(function (a, b) {
      return (a.needs ? -1 : CTR_RANK[a.st]) - (b.needs ? -1 : CTR_RANK[b.st]) || (a.ctr.to || "9999").localeCompare(b.ctr.to || "9999");
    })[0];
    var cls = r.needs ? (r.st === "ended" ? "late" : "gap") : (r.st === "term" ? "ctr-term" : "st-out");
    var txt = r.st === "ended" ? t("ctr.badge.ended") : (r.st === "term" ? t("ctr.badge.term") : (r.ctr.to ? t(r.st === "soon" ? "ctr.badge.soon" : "ctr.badge.on", { d: fmtDate(r.ctr.to) }) : ""));
    return txt ? el("span", "badge " + cls, txt) : null;
  }
  // Formats whose contract has ended while a shop product is linked
  var CTR_KINDS = { p: ["pb", "hb"], e: ["eb", "ab"] };
  function ctrSaleWarn(tt, list) {
    var out = [];
    list.forEach(function (r) {
      if ((r.st !== "ended" && r.st !== "term") || !r.fmt || r.perp) return;
      var live = (tt.fmts || []).some(function (f) { return CTR_KINDS[r.fmt].indexOf(f.k) >= 0 && f.wp; });
      if (live && out.indexOf(r.fmt) < 0) out.push(r.fmt);
    });
    return out;
  }
  // RIGHTS (CRM 1.11): "Rights: print ✓ e-book ✓ audio –" from the
  // running contracts' recorded rights; "" while none are recorded.
  var RT_MARK = { granted: "✓", consent: "±", free: "○" };
  function ctrRightsLine(list) {
    var K = window.OrosCrmCore, d = crmData();
    if (!K || !d || typeof K.rtStatus !== "function") return "";
    var any = false, rank = { granted: 0, consent: 1, free: 2 };
    var bits = ["print", "ebook", "audio"].map(function (k) {
      var b = "";
      list.forEach(function (r) {
        if (r.st !== "on" && r.st !== "soon") return;
        var x = K.rtOf(d, r.ctr.id);
        if (x && Object.keys(x).length > 2) any = true;
        var s = K.rtStatus(d, r.ctr, k);
        if (rank[s] !== undefined && (b === "" || rank[s] < rank[b])) b = s;
      });
      return t("ctr.rt." + k) + " " + (RT_MARK[b] || "–");
    });
    return any ? t("ctr.rights", { v: bits.join(" ") }) : "";
  }
  function renderCtrSec() {
    var box = $("ed-ctr"), tt = currentTitle();
    if (!box || !tt) return;
    box.textContent = "";
    box.appendChild(el("h3", "", t("ctr.sec")));
    if (!crmData()) { box.appendChild(el("p", "muted", t("ctr.noCrm"))); return; }
    var list = ctrsOf(tt);
    if (!list.length) { box.appendChild(el("p", "muted", t("ctr.none"))); return; }
    ctrSaleWarn(tt, list).forEach(function (f) { box.appendChild(el("p", "warnbox", t("ctr.sale", { f: t("ctr.fmt." + f) }))); });
    var rl = ctrRightsLine(list);
    if (rl) box.appendChild(el("p", "ctr-rights", rl));
    list.forEach(function (r) {
      var row = el("div", "fmt ctr-line" + (r.needs ? " needs" : "") + (r.st === "ended" ? " over" : ""));
      var head = el("p", "ctr-head");
      head.appendChild(el("strong", "", t("ctr.fmt." + (r.fmt || "x"))));
      head.appendChild(document.createTextNode(" · " + ctrState(r) + (r.snooze ? " · " + t("ctr.snz", { d: fmtDate(r.snooze) }) : "")));
      row.appendChild(head);
      row.appendChild(el("p", "muted", [r.who, r.ctr.t].filter(Boolean).join(" · ")));
      var ra = el("div", "send-row");
      function act(label, what) { ra.appendChild(button(label, "btn small", function () { openAt("crm", { ctr: r.ctr.id, "do": what }); })); }
      if (r.st !== "term") {
        act(t("ctr.renew"), "renew");
        if (r.needs || r.snooze) act(t("ctr.post"), "post");
        if (r.cust && r.cust.email) act(t("ctr.mail"), "mail");
        act(t("ctr.end"), "end");
      }
      act(t("ctr.more"), "");
      row.appendChild(ra);
      box.appendChild(row);
    });
    var all = el("div", "send-row");
    all.appendChild(button(t("ctr.all"), "btn small", function () { openAt("crm", { ctrs: "all" }); }));
    box.appendChild(all);
  }

  function stmtLabel(st) { return t("roy.stFor", { n: st.n, from: fmtDate(st.from), to: fmtDate(st.to) }); }
  function renderRoy() {
    var sec = $("view-roy");
    sec.textContent = "";
    sec.appendChild(el("p", "muted", t("roy.hint")));
    var hd = el("div", "ed-head");
    hd.appendChild(el("h2", "", t("roy.people")));
    sec.appendChild(hd);
    if (DI && (data.trk || []).length) {
      var imp = el("div", "send-row");
      imp.appendChild(button(t("dist.btn"), "btn small", importReport));
      sec.appendChild(imp);
      sec.appendChild(el("p", "muted small", t("dist.hint")));
    }
    var ps = RY ? RY.people(data) : [];
    if (!ps.length) sec.appendChild(el("p", "muted", t("roy.peopleNone")));
    ps.forEach(function (p) {
      var row = el("div", "trow roy-person");
      var body = el("div", "tmain");
      body.appendChild(el("div", "tname", p.n));
      body.appendChild(el("div", "tsub", t("roy.titlesN", { n: p.titles.length }) + " · " + p.titles.map(function (x) { return x.t; }).join(", ")));
      row.appendChild(body);
      row.appendChild(button(t("roy.newSt"), "btn small pri", function (e) { e.stopPropagation(); newStatement(p.n); }));
      sec.appendChild(row);
    });
    var h2 = el("div", "ed-head");
    h2.appendChild(el("h2", "", t("roy.stmts")));
    sec.appendChild(h2);
    var list = (data.stmts || []).slice().sort(function (a, b) { return a.to < b.to ? 1 : a.to > b.to ? -1 : (a.n < b.n ? -1 : 1); });
    if (!list.length) sec.appendChild(el("p", "muted", t("roy.stmtsNone")));
    list.forEach(function (st) {
      var row = button("", "trow roy-st" + (st.v === 1 ? " void" : ""), function () { viewStatement(st.id); });
      var body = el("div", "tmain");
      body.appendChild(el("div", "tname", stmtLabel(st)));
      body.appendChild(el("div", "tsub", st.v === 1 ? t("roy.void") : (st.paid ? t("roy.paidOn", { d: fmtDate(st.paid) }) : t("roy.unpaid"))));
      row.appendChild(body);
      row.appendChild(el("span", "roy-amt", cents(st.due, st.cur)));
      sec.appendChild(row);
    });
  }

  function newStatement(name) {
    if (!RY) return;
    var dlg = el("dialog", "roy-dlg");
    dlg.appendChild(el("h3", "", t("roy.st") + " · " + name));
    var pers = RY.periods(todayYmd());
    var g = el("div", "grid");
    var per = select(pers.map(function (p) { return [p.id, t("roy.p." + p.id)]; }).concat([["custom", t("roy.p.custom")]]), "half");
    g.appendChild(field(t("roy.period"), per));
    var from = input("date", pers[0].from), to = input("date", pers[0].to);
    g.appendChild(field(t("roy.from"), from));
    g.appendChild(field(t("roy.to"), to));
    dlg.appendChild(g);
    per.addEventListener("change", function () {
      var p = pers.filter(function (x) { return x.id === per.value; })[0];
      if (p) { from.value = p.from; to.value = p.to; }
      build();
    });
    [from, to].forEach(function (i) { i.addEventListener("change", function () { per.value = "custom"; build(); }); });
    var body = el("div", "roy-body");
    dlg.appendChild(body);
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("roy.issue"), "btn pri", issue);
    acts.appendChild(go);
    dlg.appendChild(acts);
    var st = null;
    function build() {
      body.textContent = "";
      st = null;
      if (!C.okYmd(from.value) || !C.okYmd(to.value) || from.value > to.value) { go.disabled = true; return; }
      st = RY.build(data, stockData(), name, from.value, to.value, data.set.cur);
      if (!st.rows.length) { body.appendChild(el("p", "muted", t("roy.empty"))); go.disabled = true; return; }
      go.disabled = false;
      if (st.warn.closed) body.appendChild(el("p", "warnbox", t("roy.warnClosed")));
      if (st.warn.missing.length) body.appendChild(el("p", "warnbox", t("roy.warnMissing", { list: st.warn.missing.filter(function (x, i, a) { return a.indexOf(x) === i; }).join(", ") })));
      var tb = el("div", "roy-rows");
      st.rows.forEach(function (r, i) {
        var line = el("div", "roy-row");
        var nm = el("div", "roy-name");
        nm.appendChild(el("div", "", r.t));
        nm.appendChild(el("div", "muted small", t("fmt." + r.k) + (r.isbn ? " · " + C.hyphen(r.isbn, data.blocks) : "") + " · " + r.pct + "% " + t("roy.base." + r.base).toLowerCase()));
        line.appendChild(nm);
        var q = input("text", String(r.q).replace(".", LANG === "en" ? "." : ","), { inputmode: "decimal", maxlength: "10", "aria-label": t("roy.units") + ": " + r.t });
        q.addEventListener("input", function () { setRow(i, "q", q); });
        line.appendChild(field(t("roy.units"), q));
        if (r.base === "net") {
          var u = input("text", String(r.u / 100).replace(".", LANG === "en" ? "." : ","), { inputmode: "decimal", maxlength: "10", "aria-label": t("roy.unit", { cur: data.set.cur }) + ": " + r.t });
          u.addEventListener("input", function () { setRow(i, "u", u); });
          line.appendChild(field(t("roy.unit", { cur: data.set.cur }), u));
        }
        var e = el("div", "roy-e");
        e.dataset.i = String(i);
        line.appendChild(e);
        tb.appendChild(line);
      });
      body.appendChild(tb);
      var sum = el("div", "roy-sum");
      sum.setAttribute("aria-live", "polite");
      body.appendChild(sum);
      paint();
    }
    function setRow(i, k, inp) {
      var raw = String(inp.value || "").trim().replace(",", ".");
      var v = raw === "" ? 0 : Number(raw);
      var bad = !isFinite(v) || (k === "u" && v < 0) || Math.abs(v) > 1e7;
      inp.classList.toggle("bad", bad);
      if (bad) { go.disabled = true; return; }
      go.disabled = false;
      st.rows[i][k] = k === "u" ? Math.round(v * 100) : Math.round(v * 1000) / 1000;
      paint();
    }
    function paint() {
      st = Object.assign(RY.recompute(st, data), { warn: st.warn });
      [].forEach.call(body.querySelectorAll(".roy-e"), function (n) {
        var r = st.rows[+n.dataset.i];
        n.textContent = t("roy.earned") + ": " + cents(r.e);
      });
      var sum = body.querySelector(".roy-sum");
      sum.textContent = "";
      var tot = st.rows.reduce(function (a, r) { return a + r.e; }, 0);
      sum.appendChild(el("div", "", t("roy.total") + ": " + cents(tot)));
      var left = 0, rec = 0;
      st.rec.forEach(function (x) { left += Math.max(0, x.left - x.e); rec += Math.min(x.left, x.e); });
      if (rec) sum.appendChild(el("div", "muted", t("roy.advRec", { a: cents(rec) })));
      if (left) sum.appendChild(el("div", "muted", t("roy.advLeft", { a: cents(left) })));
      sum.appendChild(el("strong", "", t("roy.due", { a: cents(st.due) })));
    }
    function issue() {
      if (!st || go.disabled) return;
      var row = Object.assign({}, st, { id: C.uid() });
      delete row.warn;
      dlg.close();
      commit(C.put(data, "stmts", row, Date.now()));
      toast(t("roy.issued"));
      viewStatement(row.id);
    }
    showDialog(dlg);
    build();
  }

  // ---------- 6d. A distributor's sales report (wave M4) ----------
  // The person opens the report they downloaded (DistroKid, or any CSV
  // with the columns chosen once, kept on this device); distro.js reads
  // it as data only, matches ISRC → track, UPC/EAN → release, and drafts
  // one statement per person and currency. Ticked drafts are issued like
  // any statement (a record from then on).
  var DI = window.OrosPublishDistro;
  var DIST_FIELDS = ["month", "isrc", "upc", "qty", "amt", "cur", "title", "artist", "store"];
  function headSig(h) { return h.map(function (x) { return String(x).toLowerCase(); }).join("|").slice(0, 2000); }
  function importReport() {
    if (!DI || !RY) return;
    pickFile(".csv,.tsv,.txt,.xlsx,.xls,.ods,text/csv,text/tab-separated-values,text/plain").then(function (file) {
      if (!file) return;
      if (file.size > DI.MAX_BYTES) { toast(t("dist.err.big")); return; }
      var name = String(file.name || "").slice(0, 120), resp = new Response(file);
      var got = /\.(xlsx|xls|ods)$/i.test(name)
        ? Promise.all([loadXlsx(), resp.arrayBuffer()]).then(function (r) {
            if (!r[0]) throw new Error("xlsx");
            var wb = r[0].read(new Uint8Array(r[1]), { type: "array", cellDates: true, cellFormula: false, cellHTML: false });
            var ws = wb.Sheets[wb.SheetNames[0]];
            return DI.sheetRows(ws ? r[0].utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) : []);
          })
        : resp.text().then(DI.parse);
      return got.then(function (p) {
        if (p.err) { toast(t("dist.err." + p.err)); return; }
        reportDialog(p.rows, name);
      });
    }).catch(function () { toast(t("dist.err.read")); });
  }
  var xlsxP = null;
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (xlsxP) return xlsxP;
    xlsxP = new Promise(function (resolve) {
      var sc = document.createElement("script");
      sc.src = "../vendor/xlsx.full.min.js";
      sc.onload = function () { resolve(window.XLSX || null); };
      sc.onerror = function () { xlsxP = null; resolve(null); };
      document.head.appendChild(sc);
    });
    return xlsxP;
  }
  function reportDialog(rows, fname) {
    var head = rows[0], g = DI.guess(head), sig = headSig(head);
    var map = Object.assign({}, g.map), cur = g.cur || data.set.cur;
    if (!g.preset && prefs.dist && prefs.dist.h === sig) { Object.assign(map, prefs.dist.map); cur = prefs.dist.cur || cur; }
    var links = {}, pick = {}, m = null, sts = [];
    var dlg = el("dialog", "roy-dlg dist-dlg");
    dlg.appendChild(el("h3", "", t("dist.title")));
    dlg.appendChild(el("p", "muted", (g.name ? t("dist.found", { n: g.name }) : t("dist.generic")) + (fname ? " · " + fname : "")));
    var cols = [["-1", "—"]].concat(head.map(function (h, i) { return [String(i), h || "#" + (i + 1)]; }));
    var box = el("details", "dist-map");
    box.open = !g.preset;
    box.appendChild(el("summary", "", t("dist.cols")));
    var gr = el("div", "grid");
    DIST_FIELDS.forEach(function (f) {
      var sl = select(cols, String(map[f] >= 0 ? map[f] : -1));
      sl.addEventListener("change", function () { map[f] = +sl.value; refresh(); });
      gr.appendChild(field(t("dist.f." + f), sl));
    });
    var curIn = input("text", cur, { maxlength: "3", autocapitalize: "characters", spellcheck: "false" });
    curIn.addEventListener("input", function () { cur = curIn.value.trim().toUpperCase(); refresh(); });
    gr.appendChild(field(t("dist.cur"), curIn));
    box.appendChild(gr);
    dlg.appendChild(box);
    var note = input("text", [g.name, fname].filter(Boolean).join(" · "), { maxlength: "200" });
    dlg.appendChild(field(t("dist.note"), note));
    var body = el("div", "roy-body");
    body.setAttribute("aria-live", "polite");
    dlg.appendChild(body);
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("dist.issue"), "btn pri", issue);
    acts.appendChild(go);
    dlg.appendChild(acts);
    // the tracks a line can be linked to: every track of a live release
    var trackOpts = [["", t("dist.link")]];
    data.titles.forEach(function (tt) {
      C.tracksOf(data, tt.id).forEach(function (r) { trackOpts.push([r.id, tt.t + " · " + r.no + ". " + r.t + (r.isrc ? "" : " ·  —")]); });
    });
    function sKey(x) { return R_key(x.n) + "|" + x.cur; }
    function R_key(n) { return RY.key(n); }
    function chosen(x) { return pick[sKey(x)] !== undefined ? pick[sKey(x)] : !x.overlap; }
    function refresh() {
      body.textContent = "";
      go.disabled = true;
      sts = [];
      m = null;
      if (map.month < 0 || map.amt < 0 || (map.isrc < 0 && map.upc < 0 && map.title < 0)) { body.appendChild(el("p", "warnbox", t("dist.need"))); return; }
      var okCur = /^[A-Z]{3}$/.test(cur);
      if (map.cur < 0 && !okCur) { body.appendChild(el("p", "warnbox", t("dist.needCur"))); return; }
      var r = DI.read(rows, map, { cur: okCur ? cur : "" });
      if (!r.lines.length) { body.appendChild(el("p", "warnbox", t("dist.noLines"))); return; }
      m = DI.match(data, r.lines, links);
      body.appendChild(el("p", "", t("dist.period", { from: fmtDate(m.from), to: fmtDate(m.to), n: r.lines.length })));
      if (r.bad) body.appendChild(el("p", "muted small", t("dist.bad", { n: r.bad })));
      m.curs.forEach(function (c) {
        function sum(list) { return list.filter(function (x) { return x.cur === c; }).reduce(function (a, x) { return a + x.amt; }, 0); }
        body.appendChild(el("p", "muted", t("dist.sum", { cur: c, a: cents(sum(m.tracks) + sum(m.releases), c), b: cents(sum(m.unmatched), c) })));
      });
      if (m.unmatched.length) {
        body.appendChild(el("h4", "", t("dist.unmatched") + " (" + m.unmatched.length + ")"));
        body.appendChild(el("p", "muted small", t("dist.unHint")));
        m.unmatched.slice(0, 30).forEach(function (x) {
          var row = el("div", "dist-un");
          var nm = el("div", "roy-name");
          nm.appendChild(el("div", "", [x.title, x.artist].filter(Boolean).join(" · ") || "—"));
          nm.appendChild(el("div", "muted small", (x.isrc ? "ISRC " + C.fmtIsrc(x.isrc) : x.upc ? "UPC/EAN " + x.upc : "") + " · " + cents(x.amt, x.cur)));
          row.appendChild(nm);
          var sl = select(trackOpts, links[x.key] || "");
          sl.setAttribute("aria-label", t("dist.link") + " " + (x.title || x.key));
          sl.addEventListener("change", function () { if (sl.value) links[x.key] = sl.value; else delete links[x.key]; refresh(); });
          row.appendChild(sl);
          body.appendChild(row);
        });
      }
      sts = DI.statements(data, m, { note: note.value });
      body.appendChild(el("h4", "", t("dist.sts")));
      if (!sts.length) { body.appendChild(el("p", "muted", t("dist.noSt"))); return; }
      sts.forEach(function (x) {
        var w = el("label", "dist-st");
        var cb = input("checkbox", "");
        cb.checked = chosen(x);
        cb.addEventListener("change", function () { pick[sKey(x)] = cb.checked; ready(); });
        w.appendChild(cb);
        var tx = el("span", "roy-name");
        tx.appendChild(el("div", "", x.n + " · " + t("roy.due", { a: cents(x.due, x.cur) })));
        tx.appendChild(el("div", "muted small", x.rows.map(function (rw) { return rw.t + " " + rw.pct + "%"; }).join(" · ")));
        if (x.overlap) tx.appendChild(el("div", "warnbox small", t("dist.overlap")));
        if (x.cur !== data.set.cur && x.rec.some(function (z) { var tm = (C.find(data, "titles", z.ti) || { roy: [] }).roy.filter(function (q) { return q.id === z.tr; })[0]; return tm && tm.adv > 0; }))
          tx.appendChild(el("div", "muted small", t("dist.noAdv", { cur: data.set.cur })));
        w.appendChild(tx);
        body.appendChild(w);
      });
      ready();
    }
    function ready() { go.disabled = !sts.some(chosen); }
    function issue() {
      if (go.disabled || !m) return;
      var d = data, now = Date.now(), n = 0, txt = note.value.trim().slice(0, 1000);
      sts.forEach(function (x) {
        if (!chosen(x)) return;
        var row = Object.assign({}, x, { id: C.uid(), note: txt });
        delete row.overlap;
        d = C.put(d, "stmts", row, now);
        n++;
      });
      DI.learn(d, m).forEach(function (x) {
        var tr = C.find(d, "trk", x.id);
        if (tr) d = C.put(d, "trk", Object.assign({}, tr, { isrc: x.isrc }), now);
      });
      if (!g.preset) {
        var keep = {};
        DIST_FIELDS.forEach(function (f) { keep[f] = map[f]; });
        prefs.dist = { h: sig, map: keep, cur: /^[A-Z]{3}$/.test(cur) ? cur : "" };
        savePrefs();
      }
      dlg.close();
      commit(d);
      toast(t("dist.done", { n: n }));
    }
    showDialog(dlg);
    refresh();
  }

  function stmtText(st) {
    var cur = st.cur;
    function c(v) { return cents(v, cur); }
    var out = [t("roy.mailHi", { n: st.n }), "", t("roy.mailBody", { from: fmtDate(st.from), to: fmtDate(st.to) }), ""];
    st.rows.forEach(function (r) {
      if (typeof r.fb === "number") out.push(r.t + " (" + rowKind(r) + "): " + t("dist.qty", { n: r.q }) + " · " + c(r.b) + " × " + r.pct + "% = " + c(r.e));
      else out.push(r.t + " (" + rowKind(r) + "): " + r.q + " × " + c(r.u) + " = " + c(r.b) + " × " + r.pct + "% = " + c(r.e));
    });
    out.push("");
    out.push(t("roy.total") + ": " + c(st.rows.reduce(function (a, r) { return a + r.e; }, 0)));
    st.rec.forEach(function (x) {
      if (!x.adv) return;
      var tt = C.find(data, "titles", x.ti);
      out.push(t("roy.advance") + (tt ? " · " + tt.t : "") + ": " + t("roy.advRec", { a: c(Math.min(x.left, x.e)) }) + " · " + t("roy.advLeft", { a: c(Math.max(0, x.left - x.e)) }));
    });
    out.push(t("roy.due", { a: c(st.due) }));
    if (st.note) { out.push(""); out.push(st.note); }
    if (data.set.imp) { out.push(""); out.push(data.set.imp); }
    return out.join("\n");
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; });
  }
  function stmtHtml(st) {
    function cents(v) { return money((v || 0) / 100, st.cur); }
    var rows = st.rows.map(function (r) {
      var kind = r.k ? esc(t("fmt." + r.k)) + (r.isbn ? "<br><small>" + esc(C.hyphen(r.isbn, data.blocks)) + "</small>" : "") : "<small>" + esc(rowKind(r)) + "</small>";
      return "<tr><td>" + esc(r.t) + "</td><td>" + kind +
        "</td><td class=n>" + esc(String(r.q)) + "</td><td class=n>" + esc(cents(r.b)) + "</td><td class=n>" + esc(String(r.pct)) +
        "</td><td class=n>" + esc(cents(r.e)) + "</td></tr>";
    }).join("");
    var adv = st.rec.filter(function (x) { return x.adv; }).map(function (x) {
      var tt = C.find(data, "titles", x.ti);
      return "<p>" + esc(t("roy.advance") + (tt ? " · " + tt.t : "") + ": " + cents(x.adv) + " · " + t("roy.advRec", { a: cents(Math.min(x.left, x.e)) }) + " · " + t("roy.advLeft", { a: cents(Math.max(0, x.left - x.e)) })) + "</p>";
    }).join("");
    var tot = st.rows.reduce(function (a, r) { return a + r.e; }, 0);
    return "<!doctype html><html lang=\"" + esc(LANG) + "\"><head><meta charset=\"utf-8\"><title>" + esc(t("roy.st")) + "</title><style>" +
      "body{font:12pt/1.4 system-ui,sans-serif;margin:18mm;color:#000}h1{font-size:18pt;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin:14px 0}" +
      "th,td{border-bottom:1px solid #999;padding:5px 6px;text-align:left;vertical-align:top}.n{text-align:right;white-space:nowrap}small{color:#555}" +
      ".due{font-size:14pt;font-weight:700}</style></head><body>" +
      (data.set.imp ? "<p><strong>" + esc(data.set.imp) + "</strong></p>" : "") +
      "<h1>" + esc(t("roy.st")) + "</h1><p>" + esc(stmtLabel(st)) + (st.v === 1 ? " · " + esc(t("roy.void")) : "") + "</p>" +
      "<table><thead><tr><th>" + esc(t("roy.th.title")) + "</th><th>" + esc(t("roy.th.fmt")) + "</th><th class=n>" + esc(t("roy.th.units")) +
      "</th><th class=n>" + esc(t("roy.th.base")) + "</th><th class=n>" + esc(t("roy.th.pct")) + "</th><th class=n>" + esc(t("roy.th.earned")) +
      "</th></tr></thead><tbody>" + rows + "</tbody></table>" +
      "<p>" + esc(t("roy.total") + ": " + cents(tot)) + "</p>" + adv +
      "<p class=due>" + esc(t("roy.due", { a: cents(st.due) })) + "</p>" +
      (st.paid ? "<p>" + esc(t("roy.paidOn", { d: fmtDate(st.paid) })) + "</p>" : "") +
      (st.note ? "<p><small>" + esc(st.note) + "</small></p>" : "") + "</body></html>";
  }
  function printHtml(html) {
    var old = $("roy-print");
    if (old) old.remove();
    var fr = document.createElement("iframe");
    fr.id = "roy-print";
    fr.setAttribute("aria-hidden", "true");
    fr.tabIndex = -1;
    fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    fr.addEventListener("load", function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { /* the browser refused */ } }, { once: true });
    fr.srcdoc = html;
    document.body.appendChild(fr);
  }
  function viewStatement(id) {
    var st = C.find(data, "stmts", id);
    if (!st) return;
    var dlg = el("dialog", "roy-dlg");
    dlg.appendChild(el("h3", "", t("roy.st")));
    dlg.appendChild(el("p", "", stmtLabel(st) + (st.v === 1 ? " · " + t("roy.void") : "")));
    var pre = el("pre", "roy-text", stmtText(st));
    dlg.appendChild(pre);
    dlg.appendChild(el("p", "muted", st.v === 1 ? t("roy.void") : (st.paid ? t("roy.paidOn", { d: fmtDate(st.paid) }) : t("roy.unpaid"))));
    var acts = el("div", "send-row");
    acts.appendChild(button("🖨 " + t("roy.print"), "btn small", function () { printHtml(stmtHtml(st)); }));
    if (st.v !== 1) {
      acts.appendChild(button("✉ " + t("roy.mail"), "btn small", function () {
        dlg.close();
        openAt("mail", { compose: { to: "", subject: t("roy.mailSubj", { from: fmtDate(st.from), to: fmtDate(st.to) }).slice(0, 300), body: stmtText(st).slice(0, 20000) } });
      }));
      var P = null;
      try { P = window.parent && typeof window.parent.__orosOpenBudgetNew === "function" ? window.parent : null; } catch (e) { P = null; }
      if (P && st.due > 0) acts.appendChild(button(t("roy.budget"), "btn small", function () {
        var ok = P.__orosOpenBudgetNew({ k: "o", a: st.due, d: st.paid || todayYmd(), c: "o-other", src: "publish",
          n: (t("roy.st") + " · " + stmtLabel(st)).slice(0, 140) });
        if (ok === false) toast(t("send.noApp")); else dlg.close();
      }));
      acts.appendChild(button(st.paid ? t("roy.markUnpaid") : t("roy.markPaid"), "btn small", function () {
        dlg.close();
        commit(C.put(data, "stmts", Object.assign({}, st, { paid: st.paid ? "" : todayYmd() }), Date.now()));
      }));
      acts.appendChild(button(t("roy.voidIt"), "btn small danger", function () {
        dlg.close();
        var q = el("dialog");
        q.appendChild(el("h3", "", t("roy.voidIt") + " · " + stmtLabel(st)));
        q.appendChild(el("p", "muted", t("roy.voidQ")));
        var qa = el("div", "acts");
        qa.appendChild(button(t("btn.cancel"), "btn", function () { q.close(); }));
        qa.appendChild(button(t("roy.voidIt"), "btn pri", function () {
          q.close();
          commit(C.put(data, "stmts", Object.assign({}, st, { v: 1 }), Date.now()));
        }));
        q.appendChild(qa);
        showDialog(q);
      }));
    }
    dlg.appendChild(acts);
    var a2 = el("div", "acts");
    a2.appendChild(button(t("btn.close"), "btn pri", function () { dlg.close(); }));
    dlg.appendChild(a2);
    showDialog(dlg);
  }

  // ---------- 6f. Posts (wave P12) ----------
  // Social posts planned once (text, picture, day, networks). On the
  // day they show as due here, in the Calendar and in Today; the
  // person posts each one from the network's own "new post" page with
  // the text already in it (C.postUrl), or copies it for Facebook and
  // Instagram, which have no such page. No keys, nothing sent from
  // orOS. A picture is a file on the orOS disk: a title's cover or one
  // picked from Files (copied to Publishing/Posts).
  var POST_DIR = "/internal/Publishing/Posts";
  function nowHm() {
    var d = new Date();
    return todayYmd() + " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function postLine(p) { return p.tx.replace(/\s+/g, " ").trim() || t("post.title"); }
  function renderPosts() {
    var sec = $("view-posts");
    sec.textContent = "";
    var hd = el("div", "ed-head");
    var due = C.postsDue(data, nowHm()), dueIds = {};
    due.forEach(function (p) { dueIds[p.id] = 1; });
    hd.appendChild(el("p", due.length ? "warnbox" : "muted", due.length ? t("post.dueN", { n: due.length }) : ""));
    hd.appendChild(button(t("post.add"), "btn pri", function () { postDialog(null, null); }));
    sec.appendChild(hd);
    var all = data.posts || [];
    if (!all.length) { sec.appendChild(el("p", "muted", t("post.none"))); return; }
    var next = all.filter(function (p) { return !p.done && !dueIds[p.id]; })
      .sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : (a.at < b.at ? -1 : a.at > b.at ? 1 : 0); });
    var done = all.filter(function (p) { return p.done; })
      .sort(function (a, b) { return a.done < b.done ? 1 : a.done > b.done ? -1 : 0; }).slice(0, 30);
    [["post.due", due], ["post.next", next], ["post.done", done]].forEach(function (g) {
      if (!g[1].length) return;
      sec.appendChild(el("h3", "post-h", g[0] === "post.done" ? t(g[0]) : t(g[0]) + " (" + g[1].length + ")"));
      g[1].forEach(function (p) {
        var row = button("", "trow post-row" + (dueIds[p.id] ? " due" : ""), function () { postDialog(p.id); });
        var body = el("div", "tmain");
        body.appendChild(el("div", "tname", postLine(p)));
        var tt = p.ti ? C.find(data, "titles", p.ti) : null;
        var meta = [fmtDate(p.d) + (p.at ? " " + p.at : ""), tt ? tt.t : "", p.nets.map(function (n) { return t("net." + n); }).join(", ")].filter(Boolean);
        body.appendChild(el("div", "tsub", meta.join(" · ")));
        row.appendChild(body);
        if (p.img) row.appendChild(el("span", "tside", "🖼"));
        sec.appendChild(row);
      });
    });
  }
  // A text to start from: title, people, the release line, a quote.
  function postStart(tt) {
    var by = C.authors(tt), q = C.quotes(tt)[0];
    var f = tt.fmts.filter(function (y) { return y.price > 0; })[0];
    var lines = [tt.t + (by.length ? " · " + by.join(", ") : ""),
      (tt.rel && tt.rel > todayYmd() ? t("kit.lineOn", { d: fmtDate(tt.rel) }) : t("kit.lineNow")) + (f ? " · " + money(f.price) : "")];
    if (q && q.q) lines.push("", "“" + q.q + "”" + (q.n ? " (" + q.n + ")" : ""));
    return lines.join("\n");
  }
  // id = an existing post, or null with pre = { ti } (from a title)
  function postDialog(id, pre) {
    var x = id ? C.find(data, "posts", id) : null;
    if (id && !x) return;
    var v = x || Object.assign({ d: todayYmd(), at: "", tx: "", img: "", nets: ["mastodon", "bluesky", "facebook", "instagram"], done: "" }, pre || {});
    var dlg = el("dialog", "roy-dlg post-dlg");
    dlg.appendChild(el("h3", "", x ? t("post.title") : t("post.add").replace(/^\+\s*/, "")));
    var g = el("div", "grid");
    var d = input("date", v.d);
    var at = input("time", v.at);
    g.appendChild(field(t("post.d"), d));
    g.appendChild(field(t("post.at"), at));
    var tis = [["", t("post.noTi")]].concat(data.titles.slice().sort(function (a, b) { return C.fold(a.t) < C.fold(b.t) ? -1 : 1; }).map(function (tt) { return [tt.id, tt.t]; }));
    var ti = select(tis, v.ti && C.find(data, "titles", v.ti) ? v.ti : "");
    var tf = field(t("post.ti"), ti);
    tf.classList.add("wide");
    g.appendChild(tf);
    dlg.appendChild(g);
    var tx = input("textarea", v.tx, { maxlength: "5000", rows: "6" });
    var startB = button("✨ " + t("post.start"), "btn small", function () {
      var tt = C.find(data, "titles", ti.value);
      if (!tt) return;
      tx.value = postStart(tt) + (tx.value.trim() ? "\n\n" + tx.value : "");
      count();
    });
    var txf = field(t("post.tx"), tx);
    dlg.appendChild(txf);
    var cnt = el("p", "muted small post-cnt");
    dlg.appendChild(cnt);
    var sr = el("div", "send-row");
    sr.appendChild(startB);
    dlg.appendChild(sr);
    // networks
    dlg.appendChild(el("div", "fld-lbl", t("post.nets")));
    var nb = el("div", "chips post-nets"), nets = {};
    C.POST_NETS.forEach(function (n) {
      nets[n] = v.nets.indexOf(n) >= 0;
      var b = button(t("net." + n), "chip", function () { nets[n] = !nets[n]; b.setAttribute("aria-pressed", nets[n] ? "true" : "false"); count(); });
      b.setAttribute("aria-pressed", nets[n] ? "true" : "false");
      nb.appendChild(b);
    });
    dlg.appendChild(nb);
    // picture
    var imgPath = v.img, picked = null;
    var opts = [["", t("post.imgNone")], ["cov", t("post.imgCov")], ["file", t("post.imgFile")]];
    if (v.img) opts.splice(1, 0, ["keep", t("post.imgKeep")]);
    var ims = select(opts, v.img ? "keep" : "");
    dlg.appendChild(field(t("post.img"), ims));
    var prev = el("div", "post-img");
    dlg.appendChild(prev);
    var prevUrl = "";
    function showImg(blobOrPath) {
      prev.textContent = "";
      if (prevUrl) { URL.revokeObjectURL(prevUrl); prevUrl = ""; }
      var fs = fsApi();
      var get = typeof blobOrPath === "string" ? (fs ? Promise.resolve(fs.readBlob(blobOrPath)) : Promise.resolve(null)) : Promise.resolve(blobOrPath);
      get.then(function (b) {
        if (!b) return;
        prevUrl = URL.createObjectURL(b);
        var im = el("img");
        im.alt = "";
        im.src = prevUrl;
        prev.appendChild(im);
      }).catch(function () {});
    }
    function covPath() { var tt = C.find(data, "titles", ti.value); return tt ? C.coverPath(tt.cov) : null; }
    ims.addEventListener("change", function () {
      if (ims.value === "file") {
        pickFile("image/*").then(function (f) {
          if (!f || !/^image\/(jpeg|png|webp|gif)$/.test(f.type) || f.size > 15 * 1024 * 1024) { ims.value = imgPath ? "keep" : ""; return; }
          picked = f;
          showImg(f);
        });
        return;
      }
      picked = null;
      if (ims.value === "cov") { var cp = covPath(); if (cp) showImg(cp); else prev.textContent = ""; }
      else if (ims.value === "keep" && imgPath) showImg(imgPath);
      else prev.textContent = "";
    });
    if (v.img) showImg(v.img);
    function count() {
      var n = C.postLen(tx.value), over = [];
      C.POST_NETS.forEach(function (k) { if (nets[k] && n > C.POST_MAX[k]) over.push(t("post.over", { n: n, net: t("net." + k), max: C.POST_MAX[k] })); });
      cnt.textContent = over.length ? over.join(" · ") : t("post.len", { n: n });
      cnt.className = "muted small post-cnt" + (over.length ? " bad" : "");
    }
    tx.addEventListener("input", count);
    count();
    var err = el("p", "hint bad");
    err.hidden = true;
    dlg.appendChild(err);
    // the stored picture path for what is chosen now (a picked file is copied to the disk first)
    function storeImg(pid) {
      if (ims.value === "keep") return Promise.resolve(imgPath);
      if (ims.value === "cov") return Promise.resolve(covPath() || "");
      if (ims.value === "file" && picked) {
        var fs = fsApi(), ext = picked.type === "image/png" ? "png" : picked.type === "image/webp" ? "webp" : picked.type === "image/gif" ? "gif" : "jpg";
        if (!fs) return Promise.resolve("");
        var path = POST_DIR + "/" + pid + "-" + Date.now().toString(36) + "." + ext;
        return Promise.resolve(fs.writeBlob(path, picked)).then(function () { return path; }, function () { return ""; });
      }
      return Promise.resolve("");
    }
    function rowNow(img, extra) {
      return Object.assign({ id: x ? x.id : C.uid(), d: d.value, at: at.value || "", tx: tx.value, img: img,
        nets: C.POST_NETS.filter(function (k) { return nets[k]; }), done: v.done || "", ti: ti.value || undefined }, extra || {});
    }
    function save(extra) {
      if (!C.okYmd(d.value)) { err.textContent = t("post.needDay"); err.hidden = false; return Promise.resolve(null); }
      var pid = x ? x.id : C.uid();
      return storeImg(pid).then(function (img) {
        var r = rowNow(img, Object.assign({ id: pid }, extra || {}));
        if (!r.tx.trim() && !r.img) { err.textContent = t("post.need"); err.hidden = false; tx.focus(); return null; }
        commit(C.put(data, "posts", r, Date.now()));
        imgPath = r.img;
        return r;
      });
    }
    // posting: copy the text, open the network's page (a new tab)
    var go = el("div", "send-row post-go");
    function fillGo() {
      go.textContent = "";
      C.POST_NETS.forEach(function (n) {
        if (!nets[n]) return;
        var url = C.postUrl(n, tx.value, data.set.mast), home = C.POST_HOME[n] || "";
        if (n === "mastodon" && !url) { go.appendChild(el("p", "muted small", t("post.noMast"))); return; }
        go.appendChild(button("↗ " + t(url ? "post.go" : "post.goHome", { net: t("net." + n) }), "btn small", function () {
          copyText(tx.value);
          try { window.open(url || home, "_blank", "noopener"); } catch (e) {}
        }));
      });
      go.appendChild(button("📋 " + t("post.copy"), "btn small", function () { copyText(tx.value); }));
      if (imgPath || picked || ims.value === "cov") {
        go.appendChild(button("🖼 " + t("post.copyImg"), "btn small", copyImg));
        go.appendChild(button("💾 " + t("post.saveImg"), "btn small", saveImg));
      }
    }
    function imgBlob() {
      if (picked && ims.value === "file") return Promise.resolve(picked);
      var path = ims.value === "cov" ? covPath() : imgPath, fs = fsApi();
      return path && fs ? Promise.resolve(fs.readBlob(path)) : Promise.resolve(null);
    }
    // the clipboard takes PNG only: the picture is redrawn as PNG
    function copyImg() {
      imgBlob().then(function (b) {
        if (!b || !window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) throw 0;
        return createImageBitmap(b).then(function (bm) {
          var cv = document.createElement("canvas");
          cv.width = bm.width; cv.height = bm.height;
          cv.getContext("2d").drawImage(bm, 0, 0);
          return new Promise(function (res) { cv.toBlob(res, "image/png"); });
        }).then(function (png) { return navigator.clipboard.write([new window.ClipboardItem({ "image/png": png })]); });
      }).then(function () { toast(t("post.imgCopied")); }, function () { toast(t("post.imgFail")); });
    }
    function saveImg() {
      imgBlob().then(function (b) {
        if (!b) return;
        var ext = /png/.test(b.type) ? "png" : /webp/.test(b.type) ? "webp" : /gif/.test(b.type) ? "gif" : "jpg";
        saveBlob(b, safeName(postLine({ tx: tx.value }).slice(0, 40) || "post") + "." + ext, b.type || "image/jpeg", "." + ext);
      });
    }
    nb.addEventListener("click", fillGo);
    tx.addEventListener("change", fillGo);
    ims.addEventListener("change", function () { setTimeout(fillGo, 0); });
    fillGo();
    dlg.appendChild(go);
    var acts = el("div", "acts");
    if (x) {
      acts.appendChild(button(t("post.del"), "btn danger", function () {
        dlg.close();
        var keep = JSON.parse(JSON.stringify(x));
        commit(C.remove(data, "posts", x.id, Date.now()));
        toast(t("post.deleted"), t("btn.undo"), function () { commit(C.put(data, "posts", keep, Date.now())); });
      }));
    }
    acts.appendChild(button(v.done ? t("post.unmark") : t("post.mark"), "btn", function () {
      save({ done: v.done ? "" : todayYmd() }).then(function (r) { if (r) dlg.close(); });
    }));
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.save"), "btn pri", function () {
      save().then(function (r) { if (r) { dlg.close(); if (!x) toast(t("post.saved")); } });
    }));
    dlg.appendChild(acts);
    dlg.addEventListener("close", function () { if (prevUrl) URL.revokeObjectURL(prevUrl); });
    showDialog(dlg);
    if (!x && pre && pre.ti && !v.tx) startB.click();
  }

  // ---------- 6d. Submissions + contract (wave P7) ----------
  // Manuscripts sent in: added by hand or from Mail (BR-PUB-SUB), each
  // with a status, answered with the person's own texts (set.tpl, else
  // the built-in ones) through Mail, flagged when unanswered too long.
  // A royalty term can become a contract draft in Writer.
  var subFilter = "open";
  function tplText(k) { return (data.set.tpl && data.set.tpl[k]) || t("tpl." + k + ".text"); }
  function subDays() { return data.set.subDays || 90; }
  function tplVars(o) {
    return Object.assign({ imprint: data.set.imp || "", days: subDays(), date: fmtDate(todayYmd()) }, o);
  }
  function renderSubs() {
    var sec = $("view-subs");
    sec.textContent = "";
    var late = C.subsLate(data, todayYmd(), subDays());
    if (late.length) sec.appendChild(el("p", "warnbox", t("sub.late", { n: late.length, d: subDays() })));
    var hd = el("div", "ed-head");
    var chips = el("div", "chips");
    [["open", t("sub.open")], ["all", t("sub.all")]].concat(C.SUB_ST.map(function (x) { return [x, t("sub.st." + x)]; })).forEach(function (c) {
      var b = button(c[1], "chip", function () { subFilter = c[0]; renderSubs(); });
      b.setAttribute("aria-pressed", subFilter === c[0] ? "true" : "false");
      chips.appendChild(b);
    });
    hd.appendChild(chips);
    hd.appendChild(button(t("sub.add"), "btn pri", function () { subDialog(null, null); }));
    sec.appendChild(hd);
    var lateIds = {};
    late.forEach(function (x) { lateIds[x.id] = 1; });
    var list = (data.subs || []).filter(function (x) {
      return subFilter === "all" || (subFilter === "open" ? x.st !== "yes" && x.st !== "no" : x.st === subFilter);
    }).sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : (a.id < b.id ? 1 : -1); });
    if (!(data.subs || []).length) sec.appendChild(el("p", "muted", t("sub.none")));
    else if (!list.length) sec.appendChild(el("p", "muted", t("empty.list")));
    list.forEach(function (x) {
      var row = button("", "trow roy-st sub-row", function () { subDialog(x.id, null); });
      var body = el("div", "tmain");
      body.appendChild(el("div", "tname", (x.n || x.email) + (x.t ? " · " + x.t : "")));
      var meta = [x.d ? fmtDate(x.d) : "", x.ans ? t("sub.ans", { d: fmtDate(x.ans) }) : ""].filter(Boolean).join(" · ");
      body.appendChild(el("div", "tsub", meta));
      row.appendChild(body);
      var side = el("div", "tside");
      side.appendChild(el("span", "badge sub-" + x.st, t("sub.st." + x.st)));
      if (lateIds[x.id]) side.appendChild(el("span", "badge gap", t("sub.lateOne", { d: subDays() })));
      row.appendChild(side);
      sec.appendChild(row);
    });
  }
  // id = an existing submission, or null with pre = a prefill (Mail)
  function subDialog(id, pre) {
    var x = id ? C.find(data, "subs", id) : null;
    if (id && !x) return;
    var v = x || Object.assign({ n: "", email: "", t: "", d: todayYmd(), st: "new", note: "", ans: "" }, pre || {});
    var dlg = el("dialog", "roy-dlg");
    dlg.appendChild(el("h3", "", x ? (x.n || x.email) : t("sub.add").replace(/^\+\s*/, "")));
    if (pre) dlg.appendChild(el("p", "muted", t("sub.from")));
    var g = el("div", "grid");
    var n = input("text", v.n, { maxlength: "120", autocomplete: "off" });
    var em = input("email", v.email, { maxlength: "200", autocomplete: "off" });
    var tt = input("text", v.t, { maxlength: "200" });
    var d = input("date", v.d);
    var st = select(C.SUB_ST.map(function (k) { return [k, t("sub.st." + k)]; }), v.st);
    g.appendChild(field(t("sub.n"), n));
    g.appendChild(field(t("sub.email"), em));
    var tf = field(t("sub.t"), tt);
    tf.classList.add("wide");
    g.appendChild(tf);
    g.appendChild(field(t("sub.d"), d));
    g.appendChild(field(t("sub.st"), st));
    var note = input("textarea", v.note, { maxlength: "4000", rows: "4" });
    var nf = field(t("sub.note"), note);
    nf.classList.add("wide");
    g.appendChild(nf);
    dlg.appendChild(g);
    if (v.ans) dlg.appendChild(el("p", "muted", t("sub.ans", { d: fmtDate(v.ans) })));
    function row(extra) {
      return Object.assign({ id: x ? x.id : C.uid(), n: n.value.trim(), email: em.value.trim(), t: tt.value.trim(),
        d: C.okYmd(d.value) ? d.value : "", st: st.value, note: note.value, ans: v.ans || "", ti: v.ti }, extra || {});
    }
    function save(extra) {
      var r = row(extra);
      if (!r.n && !r.email) { n.focus(); return null; }
      commit(C.put(data, "subs", r, Date.now()));
      return r;
    }
    // an answer: Mail opens with the text; the submission is saved with
    // the day and the status the answer implies
    function answer(k) {
      var r = save({ ans: todayYmd(), st: k === "no" ? "no" : k === "yes" ? "yes" : (st.value === "new" ? "read" : st.value) });
      if (!r) return;
      dlg.close();
      var vars = tplVars({ name: r.n || r.email, title: r.t || "" });
      var body = C.fillTpl(tplText(k), vars), subj = C.fillTpl(t("sub.subj." + k), vars);
      if (r.email) openAt("mail", { compose: { to: r.email, subject: subj.slice(0, 300), body: body.slice(0, 20000) } });
      else { copyText(body); toast(t("sub.noMail")); }
    }
    var ans = el("div", "send-row");
    ans.appendChild(button("✉ " + t("sub.ack"), "btn small", function () { answer("ack"); }));
    ans.appendChild(button("✉ " + t("sub.no"), "btn small", function () { answer("no"); }));
    ans.appendChild(button("✉ " + t("sub.yes"), "btn small", function () { answer("yes"); }));
    if (v.ti && C.find(data, "titles", v.ti)) {
      ans.appendChild(button("📖 " + t("sub.openTitle"), "btn small", function () { dlg.close(); openTitle(v.ti); }));
    } else {
      ans.appendChild(button("📖 " + t("sub.mkTitle"), "btn small", function () {
        var name = tt.value.trim() || t("untitled"), tid = C.uid(), now = Date.now();
        var trow = { id: tid, t: name, st: "idea", ppl: n.value.trim() ? [{ r: "a", n: n.value.trim() }] : [], fmts: [], notes: note.value.slice(0, 4000) };
        var r = row({ st: "yes", ti: tid });
        if (!r.n && !r.email) { n.focus(); return; }
        dlg.close();
        commit(C.put(C.put(data, "titles", trow, now), "subs", r, now));
        toast(t("sub.titleMade"));
        openTitle(tid);
      }));
    }
    dlg.appendChild(ans);
    var acts = el("div", "acts");
    if (x) acts.appendChild(button(t("sub.del"), "btn danger", function () {
      dlg.close();
      var keep = JSON.parse(JSON.stringify(x));
      commit(C.remove(data, "subs", x.id, Date.now()));
      toast(t("sub.deleted"), t("btn.undo"), function () { commit(C.put(data, "subs", keep, Date.now())); });
    }));
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.save"), "btn pri", function () { if (save()) dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    if (!x && !pre) n.focus();
  }
  function tplDialog() {
    var dlg = el("dialog", "roy-dlg");
    dlg.appendChild(el("h3", "", t("tpl.title")));
    dlg.appendChild(el("p", "muted", t("tpl.hint")));
    var areas = {};
    C.TPL_KEYS.forEach(function (k) {
      var a = input("textarea", tplText(k), { maxlength: k === "con" ? "20000" : "6000", rows: k === "con" ? "10" : "6" });
      areas[k] = a;
      dlg.appendChild(field(t("tpl." + k), a));
    });
    var days = input("number", String(subDays()), { min: "1", max: "365", inputmode: "numeric" });
    dlg.appendChild(field(t("tpl.days"), days));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.save"), "btn pri", function () {
      var tp = {};
      C.TPL_KEYS.forEach(function (k) {
        var val = areas[k].value;
        // the built-in text, unchanged, stays built-in (so it follows the language)
        if (val.trim() && val !== t("tpl." + k + ".text")) tp[k] = val;
      });
      var dd = C.num(days.value, 1, 365, 0) || 90;
      dlg.close();
      commit(C.setSet(data, { tpl: tp, subDays: dd === 90 ? 0 : dd }, Date.now()));
      toast(t("set.done"));
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }
  function contractToWriter(termId) {
    var tt = currentTitle();
    var r = tt && (tt.roy || []).filter(function (x) { return x.id === termId; })[0];
    if (!r) return;
    var fmts = (tt.fmts || []).filter(function (f) { return !r.k || f.k === r.k; })
      .map(function (f) { return t("fmt." + f.k) + (f.isbn ? " (ISBN " + C.hyphen(f.isbn, data.blocks) + ")" : ""); });
    var vars = tplVars({ name: r.n, title: tt.t, pct: String(r.pct).replace(".", LANG === "en" ? "." : ","),
      base: t("con.base." + r.base), adv: r.adv ? money(r.adv) : money(0),
      formats: fmts.length ? fmts.join(", ") : (r.k ? t("fmt." + r.k) : t("roy.k.all")) });
    openAt("writer", { newDoc: { title: t("con.doc", { t: tt.t, n: r.n }).slice(0, 120), text: C.fillTpl(tplText("con"), vars) } });
  }

  // ---------- 6e. Review copies (wave P8) ----------
  // Per title: who got a copy, follow-ups after 3 weeks (Mail), and the
  // review that came (link + quote), which Newsletter blocks then carry.
  function writeRc(list) {
    writeTitle({ rc: list });
    renderRc();
  }
  function renderRc() {
    var box = $("ed-rc"), tt = currentTitle();
    if (!box || !tt) return;
    box.textContent = "";
    box.appendChild(el("h3", "", t("sec.rc")));
    var list = (tt.rc || []).slice().sort(function (a, b) { return (a.d || "") < (b.d || "") ? 1 : (a.d || "") > (b.d || "") ? -1 : (a.id < b.id ? -1 : 1); });
    if (!list.length) box.appendChild(el("p", "muted", t("rc.none")));
    var due = {};
    C.rcDue({ titles: [tt] }, todayYmd()).forEach(function (x) { due[x.rc.id] = 1; });
    list.forEach(function (x) {
      var row = button("", "trow roy-st rc-row", function () { rcDialog(x.id); });
      var body = el("div", "tmain");
      body.appendChild(el("div", "tname", [x.n, x.out].filter(Boolean).join(" · ")));
      var meta = [x.d ? t("rc.d") + " " + fmtDate(x.d) : "", x.fu ? t("rc.fu", { d: fmtDate(x.fu) }) : "", x.q ? "“" + x.q.slice(0, 80) + (x.q.length > 80 ? "…" : "") + "”" : ""];
      body.appendChild(el("div", "tsub", meta.filter(Boolean).join(" · ")));
      row.appendChild(body);
      var side = el("div", "tside");
      side.appendChild(el("span", "badge rc-" + x.st, t("rc.st." + x.st)));
      if (due[x.id]) side.appendChild(el("span", "badge gap", t("rc.late")));
      row.appendChild(side);
      box.appendChild(row);
    });
    var acts = el("div", "send-row");
    var add = button(t("rc.add"), "btn small", function () { rcDialog(null); });
    add.disabled = list.length >= C.MAX_RC;
    acts.appendChild(add);
    var qs = C.quotes(tt);
    if (qs.length) acts.appendChild(button("❝ " + t("rc.copyQ"), "btn small", function () {
      copyText(qs.map(function (q) { return "“" + q.q + "” — " + q.who + (q.url ? "\n" + q.url : ""); }).join("\n\n"));
    }));
    box.appendChild(acts);
  }
  function rcDialog(id) {
    flushEdits();
    var tt = currentTitle();
    if (!tt) return;
    var x = id ? (tt.rc || []).filter(function (r) { return r.id === id; })[0] : null;
    var v = x || { n: "", out: "", email: "", d: todayYmd(), st: "sent", url: "", q: "", rd: "", fu: "" };
    var dlg = el("dialog", "roy-dlg");
    dlg.appendChild(el("h3", "", x ? [x.n, x.out].filter(Boolean).join(" · ") : t("rc.add").replace(/^\+\s*/, "")));
    var press = C.pressList(data);
    var dl = el("datalist");
    dl.id = "rc-names";
    press.forEach(function (p) { var o = el("option"); o.value = p.n || p.out; dl.appendChild(o); });
    dlg.appendChild(dl);
    var g = el("div", "grid");
    var n = input("text", v.n, { maxlength: "120", list: "rc-names", autocomplete: "off" });
    var out = input("text", v.out, { maxlength: "120" });
    var em = input("email", v.email, { maxlength: "200", autocomplete: "off" });
    // a name from the list fills in the outlet and the address
    n.addEventListener("change", function () {
      var k = C.fold(n.value), p = press.filter(function (r) { return C.fold(r.n || r.out) === k; })[0];
      if (p && !out.value) out.value = p.out || "";
      if (p && !em.value) em.value = p.email || "";
    });
    var d = input("date", v.d);
    var st = select(C.RC_ST.map(function (k) { return [k, t("rc.st." + k)]; }), v.st);
    g.appendChild(field(t("rc.n"), n));
    g.appendChild(field(t("rc.out"), out));
    g.appendChild(field(t("rc.email"), em));
    g.appendChild(field(t("rc.d"), d));
    g.appendChild(field(t("rc.st"), st));
    var rd = input("date", v.rd);
    var rdf = field(t("rc.rd"), rd);
    g.appendChild(rdf);
    var url = input("url", v.url, { maxlength: "500", placeholder: "https://" });
    var uf = field(t("rc.url"), url);
    uf.classList.add("wide");
    g.appendChild(uf);
    var q = input("textarea", v.q, { maxlength: "600", rows: "3" });
    var qf = field(t("rc.q"), q);
    qf.classList.add("wide");
    g.appendChild(qf);
    dlg.appendChild(g);
    function sync() { var on = st.value === "rev"; rdf.hidden = !on; uf.hidden = !on; qf.hidden = !on; }
    st.addEventListener("change", function () { if (st.value === "rev" && !rd.value) rd.value = todayYmd(); sync(); });
    sync();
    var err = el("p", "hint bad");
    err.hidden = true;
    dlg.appendChild(err);
    function row(extra) {
      var rev = st.value === "rev";
      return Object.assign({ id: x ? x.id : C.uid(), n: n.value.trim(), out: out.value.trim(), email: em.value.trim(),
        d: C.okYmd(d.value) ? d.value : "", st: st.value, url: rev ? url.value.trim() : "", q: rev ? q.value.trim() : "",
        rd: rev && C.okYmd(rd.value) ? rd.value : "", fu: v.fu || "" }, extra || {});
    }
    function save(extra) {
      var r = row(extra);
      if (!r.n && !r.out) { n.focus(); return null; }
      if (r.url && !/^https:\/\/[^\s<>\x22]+$/.test(r.url)) { err.textContent = t("rc.badUrl"); err.hidden = false; url.focus(); return null; }
      var cur = currentTitle();
      if (!cur) return null;
      writeRc((cur.rc || []).filter(function (y) { return y.id !== r.id; }).concat([r]));
      return r;
    }
    var more = el("div", "send-row");
    more.appendChild(button("✉ " + t("rc.follow"), "btn small", function () {
      var r = save({ fu: todayYmd() });
      if (!r) return;
      dlg.close();
      var vars = { name: r.n || r.out, title: tt.t, imprint: data.set.imp || "" };
      var body = C.fillTpl(t("rc.fuBody"), vars);
      if (r.email) openAt("mail", { compose: { to: r.email, subject: C.fillTpl(t("rc.fuSubj"), vars).slice(0, 300), body: body } });
      else { copyText(body); toast(t("sub.noMail")); }
    }));
    dlg.appendChild(more);
    var acts = el("div", "acts");
    if (x) acts.appendChild(button(t("rc.del"), "btn danger", function () {
      dlg.close();
      var cur = currentTitle();
      if (cur) writeRc((cur.rc || []).filter(function (y) { return y.id !== x.id; }));
    }));
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.save"), "btn pri", function () { if (save()) dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    if (!x) n.focus();
  }

  // ---------- 7. Barcode dialog ----------
  function barcodeDialog(tt, fmtId) {
    flushEdits();
    tt = currentTitle() || tt;
    var f = tt && tt.fmts.filter(function (x) { return x.id === fmtId; })[0];
    if (!f || !f.isbn) return;
    var svg = C.barcodeSvg(f.isbn, data.blocks);
    if (!svg) return;
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("bc.title", { fmt: t("fmt." + f.k) })));
    var prev = el("div", "bc-prev");
    var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    var im = el("img");
    im.alt = "ISBN " + C.hyphen(f.isbn, data.blocks);
    im.src = url;
    prev.appendChild(im);
    dlg.appendChild(prev);
    dlg.appendChild(el("p", "muted", t("bc.hint")));
    var base = "ISBN-" + f.isbn;
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.copy") + " ISBN", "btn", function () { copyText(C.hyphen(f.isbn, data.blocks)); }));
    acts.appendChild(button(t("bc.svg"), "btn", function () { saveBlob(new Blob([svg], { type: "image/svg+xml" }), base + ".svg", "image/svg+xml", ".svg"); }));
    acts.appendChild(button(t("bc.png"), "btn", function () {
      var img = new Image();
      img.onload = function () {
        var cv = document.createElement("canvas");
        cv.width = 1130;                         // ≈ 770 dpi at the standard 37 mm
        cv.height = Math.round(1130 * img.naturalHeight / (img.naturalWidth || 1));
        var g = cv.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob(function (b) { if (b) saveBlob(b, base + ".png", "image/png", ".png"); }, "image/png");
      };
      img.src = url;
    }));
    acts.appendChild(button(t("btn.close"), "btn pri", function () { dlg.close(); }));
    dlg.appendChild(acts);
    dlg.addEventListener("close", function () { setTimeout(function () { URL.revokeObjectURL(url); }, 2000); });
    showDialog(dlg);
  }

  // ---------- 8. ISBN register ----------
  function renderIsbn() {
    var sec = $("view-isbn");
    sec.textContent = "";
    var cl = C.clashes(data);
    if (cl.length) {
      var wb = el("div", "warnbox");
      wb.appendChild(el("strong", "", t("clash.title")));
      var ul = el("ul");
      ul.style.margin = "6px 0 0 18px";
      cl.forEach(function (c) {
        ul.appendChild(el("li", "", t("clash.one", { isbn: C.hyphen(c.isbn, data.blocks), list: c.uses.map(useLabel).join(", ") })));
      });
      wb.appendChild(ul);
      sec.appendChild(wb);
    }

    var hd = el("div", "ed-head");
    hd.appendChild(el("h2", "", t("isbn.blocks")));
    hd.appendChild(button(t("isbn.addBlock"), "btn pri", addBlockDialog));
    sec.appendChild(hd);
    if (!data.blocks.length) sec.appendChild(el("p", "muted", t("isbn.blocksNone")));
    data.blocks.forEach(function (b) {
      var u = C.blockUsage(data, b.id);
      if (!u) return;
      var box = el("div", "block");
      var bh = el("div", "block-head");
      bh.appendChild(el("strong", "", b.p));
      if (b.note) bh.appendChild(el("span", "muted", b.note));
      bh.appendChild(el("span", "spacer"));
      bh.appendChild(button(t("blk.del"), "btn small danger", function () { removeBlock(b); }));
      box.appendChild(bh);
      box.appendChild(el("div", "muted", t("blk.used", { used: u.used, size: u.size, free: u.free })));
      var meter = el("div", "meter"), bar = el("i");
      bar.style.width = Math.min(100, Math.round(100 * u.used / u.size)) + "%";
      meter.appendChild(bar);
      box.appendChild(meter);
      var nx = C.nextFree(data, b.id), nl = el("div", "next");
      if (nx) {
        nl.appendChild(el("span", "", t("blk.next")));
        nl.appendChild(el("code", "isbn", C.hyphen(nx, data.blocks)));
        nl.appendChild(button(t("btn.copy"), "btn small", function () { copyText(C.hyphen(nx, data.blocks)); }));
        nl.appendChild(button(t("blk.newWith"), "btn small", function () { newTitleDialog({ isbn: nx }); }));
      } else nl.appendChild(el("span", "muted", t("blk.full")));
      box.appendChild(nl);
      if (u.rows.length) {
        var det = el("details");
        det.style.marginTop = "10px";
        det.appendChild(el("summary", "", t("blk.show", { n: u.rows.length })));
        var nums = el("ul", "nums");
        nums.style.marginTop = "6px";
        u.rows.forEach(function (r) {
          var li = el("li");
          li.appendChild(el("code", "isbn", C.hyphen(r.isbn, data.blocks)));
          r.uses.forEach(function (us) {
            if (us.x) { li.appendChild(el("span", "muted", t("isbn.elsewhere"))); return; }
            li.appendChild(button(useLabel(us), "linkish", function () { openTitle(us.title); }));
          });
          nums.appendChild(li);
        });
        det.appendChild(nums);
        box.appendChild(det);
      }
      sec.appendChild(box);
    });

    // Used outside the app
    var xs = el("section", "sec");
    xs.appendChild(el("h3", "", t("x.title")));
    xs.appendChild(el("p", "muted", t("x.hint")));
    var xl = el("ul", "nums");
    xl.style.margin = "8px 0";
    if (!data.isbnx.length) xl.appendChild(el("li", "muted", t("x.none")));
    data.isbnx.forEach(function (x) {
      var li = el("li");
      li.appendChild(el("code", "isbn", C.hyphen(x.id, data.blocks)));
      if (x.note) li.appendChild(el("span", "", x.note));
      li.appendChild(button(t("btn.remove"), "btn small", function () {
        var keep = JSON.parse(JSON.stringify(x));
        commit(C.remove(data, "isbnx", x.id, Date.now()));
        toast(t("x.removed"), t("btn.undo"), function () { commit(C.put(data, "isbnx", keep, Date.now())); });
      }));
      xl.appendChild(li);
    });
    xs.appendChild(xl);
    xs.appendChild(button(t("x.add"), "btn small", addXDialog));
    sec.appendChild(xs);

    // Release codes (wave M1)
    renderMusicCodes(sec);

    // Checker
    var ck = el("section", "sec");
    ck.appendChild(el("h3", "", t("chk.title")));
    var ci = input("text", "", { placeholder: t("chk.ph"), "aria-label": t("chk.title"), autocomplete: "off", spellcheck: "false" });
    var out = el("p", "hint");
    out.style.marginTop = "6px";
    ci.addEventListener("input", function () {
      var v = ci.value.trim();
      out.className = "hint";
      out.textContent = "";
      if (!v) return;
      var p = C.parseIsbn(v);
      var pi = C.parseIsrc(v), pu = C.parseUpc(v);
      if (!p.ok && (pi.ok || pu.ok)) {
        var code = pi.ok ? pi.isrc : pu.upc, cu = C.usedCodes(data)[pi.ok ? code : C.upcKey(code)] || [];
        out.className = "hint good";
        out.textContent = t("chk.code", { kind: pi.ok ? "ISRC" : code.length === 12 ? "UPC-A" : "EAN-13", c: pi.ok ? C.fmtIsrc(code) : code }) + " · " +
          (cu.length ? t("chk.uses", { list: cu.map(codeUseLabel).join(", ") }) : t("chk.free"));
        return;
      }
      if (!p.ok) { out.className = "hint bad"; out.textContent = t("isbn." + p.why); return; }
      var ten = C.isbn10(p.isbn), uses = C.used(data)[p.isbn] || [];
      out.className = "hint good";
      out.textContent = t("chk.ok", { thirteen: C.hyphen(p.isbn, data.blocks), ten: ten ? t("chk.ten", { ten: ten }) : "" }) + " · " +
        (uses.length ? t("chk.uses", { list: uses.map(useLabel).join(", ") }) : t("chk.free"));
    });
    ck.appendChild(ci);
    ck.appendChild(out);
    sec.appendChild(ck);
  }
  function addBlockDialog() {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("isbn.addBlock")));
    var p = input("text", "", { placeholder: t("blk.prefix.ph"), maxlength: "20", inputmode: "numeric", autocomplete: "off" });
    var n = input("text", "", { maxlength: "200" });
    var hint = el("span", "hint");
    dlg.appendChild(field(t("blk.prefix"), p, hint));
    dlg.appendChild(field(t("blk.note"), n));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("btn.add"), "btn pri", function () {
      var pb = C.parseBlock(p.value);
      if (!pb) { hint.className = "hint bad"; hint.textContent = t("blk.bad"); p.focus(); return; }
      if (data.blocks.some(function (b) { var o = C.parseBlock(b.p); return o && o.d === pb.d; })) {
        hint.className = "hint bad"; hint.textContent = t("blk.dup"); return;
      }
      dlg.close();
      commit(C.put(data, "blocks", { id: C.uid(), p: pb.p, note: n.value }, Date.now()));
    });
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); go.click(); } });
    showDialog(dlg);
    p.focus();
  }
  function removeBlock(b) {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("blk.del")));
    dlg.appendChild(el("p", "", t("blk.delAsk", { p: b.p })));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.remove"), "btn pri", function () {
      dlg.close();
      var keep = JSON.parse(JSON.stringify(b));
      commit(C.remove(data, "blocks", b.id, Date.now()));
      toast(t("blk.removed"), t("btn.undo"), function () { commit(C.put(data, "blocks", keep, Date.now())); });
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }
  function addXDialog() {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("x.add")));
    var i = input("text", "", { maxlength: "20", inputmode: "numeric", autocomplete: "off" });
    var hint = el("span", "hint");
    var n = input("text", "", { maxlength: "200" });
    dlg.appendChild(field(t("x.isbn"), i, hint));
    dlg.appendChild(field(t("x.note"), n));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    var go = button(t("btn.add"), "btn pri", function () {
      var p = C.parseIsbn(i.value);
      if (!p.ok) { hint.className = "hint bad"; hint.textContent = t("isbn." + p.why); i.focus(); return; }
      dlg.close();
      commit(C.put(data, "isbnx", { id: p.isbn, note: n.value }, Date.now()));
      toast(t("x.done"));
    });
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); go.click(); } });
    showDialog(dlg);
    i.focus();
  }

  // ---------- 9. Settings ----------
  function settingsDialog() {
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("set.title")));
    var list = CURRENCIES.indexOf(data.set.cur) >= 0 ? CURRENCIES : CURRENCIES.concat([data.set.cur]);
    var cur = select(list.map(function (c) { return [c, c]; }), data.set.cur);
    dlg.appendChild(field(t("set.cur"), cur));
    var imp = input("text", data.set.imp, { maxlength: "120", autocomplete: "organization" });
    dlg.appendChild(field(t("set.imp"), imp, el("span", "hint", t("set.impHint"))));
    var own = input("text", data.set.own || "", { maxlength: "300", autocomplete: "off" });
    dlg.appendChild(field(t("set.own"), own, el("span", "hint", t("set.ownHint"))));
    var mast = input("text", data.set.mast || "", { maxlength: "100", autocomplete: "off", inputmode: "url", placeholder: "mastodon.social" });
    dlg.appendChild(field(t("post.mast"), mast));
    var more = el("div", "send-row");
    more.appendChild(button(t("tpl.title") + "…", "btn small", function () { dlg.close(); tplDialog(); }));
    dlg.appendChild(more);
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("btn.save"), "btn pri", function () {
      dlg.close();
      var patch = {};
      if (cur.value !== data.set.cur) patch.cur = cur.value;
      if (imp.value.trim() !== data.set.imp) patch.imp = imp.value.trim();
      if (mast.value.trim() !== (data.set.mast || "")) patch.mast = mast.value.trim();
      if (own.value.trim() !== (data.set.own || "")) patch.own = own.value.trim();
      if (Object.keys(patch).length) { commit(C.setSet(data, patch, Date.now())); toast(t("set.done")); }
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ---------- 10. Dialogs + toast ----------
  function showDialog(dlg) {
    document.body.appendChild(dlg);
    dlg.addEventListener("close", function () { setTimeout(function () { dlg.remove(); }, 0); });
    if (typeof dlg.showModal === "function") dlg.showModal();
    else dlg.setAttribute("open", "");
  }
  var toastTimer = 0;
  function toast(msg, actLabel, act) {
    var box = $("toast");
    box.textContent = "";
    box.appendChild(el("span", "", msg));
    if (actLabel && act) {
      box.appendChild(button(actLabel, "", function () {
        box.classList.remove("show");
        act();
      }));
    }
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, act ? 8000 : 3200);
  }

  // ---------- render ----------
  function render() {
    var tab = TABS.indexOf(view.name) > 0 ? view.name : "titles";
    [].forEach.call(document.querySelectorAll(".tab"), function (b) {
      b.setAttribute("aria-selected", b.dataset.tab === tab ? "true" : "false");
    });
    $("view-list").hidden = view.name !== "list";
    $("view-title").hidden = view.name !== "title";
    $("view-isbn").hidden = view.name !== "isbn";
    $("view-roy").hidden = view.name !== "roy";
    $("view-subs").hidden = view.name !== "subs";
    $("view-posts").hidden = view.name !== "posts";
    $("view-cost").hidden = view.name !== "cost";
    if (view.name === "list") renderList();
    else if (view.name === "title") renderEditor();
    else if (view.name === "roy") renderRoy();
    else if (view.name === "subs") renderSubs();
    else if (view.name === "posts") renderPosts();
    else if (view.name === "cost") renderCost();
    else renderIsbn();
  }

  function wire() {
    $("new-btn").addEventListener("click", function () { newTitleDialog(); });
    $("settings-btn").addEventListener("click", settingsDialog);
    [].forEach.call(document.querySelectorAll(".tab"), function (b) {
      b.addEventListener("click", function () {
        prefs.tab = b.dataset.tab;
        savePrefs();
        setView({ name: b.dataset.tab === "titles" ? "list" : b.dataset.tab, id: "" });
        render();
      });
    });
  }

  // ---------- 11. Keyboard (Contract Β) + deep link ----------
  document.addEventListener("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
    var p = null; try { p = window.parent; } catch (err) { return; }
    if (!(p && p !== window && p.orosShortcuts &&
          typeof p.orosShortcuts.handle === "function")) return;
    if (p.orosShortcuts.handle(e)) e.stopPropagation();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape" && view.name === "title" && !document.querySelector("dialog[open]")) {
      setView({ name: "list", id: "" });
      render();
    }
  });

  // target = { title: id } | { view: "isbn" | "roy" | "subs" | "posts" | "cost" } | { post: id } |
  // { asNew: { post: 1, tx, d, at?, nets?, book? } } (the Assistant's post card) |
  // { submit: { n?, email?, t?, d?, note? } } (Mail, BR-PUB-SUB) | { isbn: "…" } (opens the
  // title that has it, else the register) | { new: { t|title, author?,
  // isbn?, rel?, plan? } } or { asNew: {…} } (the Assistant's card) asks
  // before creating; nothing is written on arrival.
  window.__orosOpenAt = function (target) {
    if (!target || typeof target !== "object") return;
    // Layout's EPUB export (LY-EPUB, "Mark ready in Publishing"): the
    // e-book format records the EPUB made today; the person pressed it
    if (target.epubReady && typeof target.epubReady === "object") {
      var er = target.epubReady, et = typeof er.title === "string" ? C.find(data, "titles", er.title) : null;
      var ef = et && typeof er.fmt === "string" ? (et.fmts || []).filter(function (x) { return x.id === er.fmt; })[0] : null;
      if (!ef) { toast(t("ep.noFmt")); return; }
      openTitle(et.id);
      var rec = { f: ef.id, d: todayYmd(), n: typeof er.bytes === "number" ? er.bytes : 0 };
      if (typeof er.path === "string" && C.EPS_RE.test(er.path)) rec.p = er.path;
      writeTitle({ eps: (currentTitle().eps || []).filter(function (x) { return x.f !== ef.id; }).concat([rec]) }, true);
      render();
      toast(t("ep.marked"));
      return;
    }
    // Studio's "Write the length to Publishing" (Studio wave A4): the title opens and a
    // dialog asks; only a yes writes the minutes into that audiobook edition
    if (target.abDur && typeof target.abDur === "object") { abDurDialog(target.abDur); return; }
    if (typeof target.title === "string" && C.find(data, "titles", target.title)) {
      openTitle(target.title);
      // Writer's "Add the translator" (WR-CAT proposal 1): the dialog filled in, nothing saved before Add
      var ap = target.addPerson;
      if (ap && typeof ap === "object" && currentTitle().ppl.length < C.MAX_PPL) {
        addPersonDialog({ r: C.ROLES.indexOf(ap.r) >= 0 ? ap.r : "", n: typeof ap.n === "string" ? ap.n.replace(/\s+/g, " ").trim().slice(0, 120) : "" });
      }
      return;
    }
    if (TABS.indexOf(target.view) > 0) { setView({ name: target.view, id: "" }); render(); return; }
    // the Calendar's "Post" row (wave P12)
    if (typeof target.post === "string") {
      setView({ name: "posts", id: "" });
      render();
      if (C.find(data, "posts", target.post)) postDialog(target.post);
      return;
    }
    // BR-PUB-SUB: Mail's "Other apps" (wave P7): the form opens
    // filled in; nothing is saved before Save
    if (target.submit && typeof target.submit === "object") {
      setView({ name: "subs", id: "" });
      render();
      var sb = target.submit;
      subDialog(null, { n: typeof sb.n === "string" ? sb.n : "", email: typeof sb.email === "string" ? sb.email : "",
        t: typeof sb.t === "string" ? sb.t : "", d: C.okYmd(sb.d) ? sb.d : todayYmd(), note: typeof sb.note === "string" ? sb.note : "" });
      return;
    }
    if (typeof target.isbn === "string") {
      var p = C.parseIsbn(target.isbn), uses = p.ok ? (C.used(data)[p.isbn] || []).filter(function (u) { return u.title; }) : [];
      if (uses.length) { openTitle(uses[0].title); return; }
      setView({ name: "isbn", id: "" });
      render();
      return;
    }
    // the Assistant's "post" card (wave P14): the post dialog, filled in, nothing saved
    if (target.asNew && typeof target.asNew === "object" && target.asNew.post === 1) {
      var ap = target.asNew, bk = typeof ap.book === "string" ? C.fold(ap.book) : "";
      var tt = bk ? data.titles.filter(function (x) { return C.fold(x.t) === bk; })[0] : null;
      setView({ name: "posts", id: "" });
      render();
      var pre = { tx: typeof ap.tx === "string" ? ap.tx.slice(0, 5000) : "", d: C.okYmd(ap.d) ? ap.d : todayYmd(),
        at: typeof ap.at === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(ap.at) ? ap.at : "" };
      var nets = Array.isArray(ap.nets) ? ap.nets.filter(function (k) { return C.POST_NETS.indexOf(k) >= 0; }) : [];
      if (nets.length) pre.nets = nets;
      if (tt) { pre.ti = tt.id; if (C.coverPath(tt.cov)) pre.img = C.coverPath(tt.cov); }
      postDialog(null, pre);
      return;
    }
    // { asNew } is the Assistant's propose_entry "book" card (wave P4): the same dialog
    var n = target["new"] && typeof target["new"] === "object" ? target["new"] : target.asNew && typeof target.asNew === "object" ? target.asNew : null;
    if (n) {
      var pi = C.parseIsbn(typeof n.isbn === "string" ? n.isbn : "");
      setView({ name: "list", id: "" });
      render();
      newTitleDialog({ t: typeof (n.t || n.title) === "string" ? String(n.t || n.title).slice(0, 200) : "",
        author: typeof n.author === "string" ? n.author.slice(0, 120) : "", isbn: pi.ok ? pi.isbn : "",
        rel: C.okYmd(n.rel) ? n.rel : "", plan: n.plan === 1 });
    }
  };
  function abDurDialog(o) {
    var tt = typeof o.title === "string" ? C.find(data, "titles", o.title) : null;
    var f = tt ? tt.fmts.filter(function (x) { return x.id === o.fmt && x.k === "ab"; })[0] : null;
    var min = typeof o.min === "number" && isFinite(o.min) ? Math.round(o.min) : 0;
    if (!f || min < 1 || min > 100000) return;
    openTitle(tt.id);
    if (f.dur === min) { toast(t("abdur.same", { n: min })); return; }
    var dlg = el("dialog");
    dlg.appendChild(el("h3", "", t("abdur.title")));
    dlg.appendChild(el("p", "", t(f.dur ? "abdur.change" : "abdur.set", { t: tt.t, n: min, old: f.dur || 0 })));
    var acts = el("div", "acts");
    acts.appendChild(button(t("btn.cancel"), "btn", function () { dlg.close(); }));
    acts.appendChild(button(t("abdur.yes"), "btn pri", function () {
      dlg.close();
      var cur = C.find(data, "titles", tt.id);
      if (!cur || !cur.fmts.some(function (x) { return x.id === f.id; })) return;
      commit(C.put(data, "titles", Object.assign({}, cur, { fmts: cur.fmts.map(function (x) { return x.id === f.id ? Object.assign({}, x, { dur: min }) : x; }) }), Date.now()));
      toast(t("abdur.done", { n: min }));
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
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

  // ---------- 12. Palette + boot ----------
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

  function boot() {
    load();
    applyI18n();
    wire();
    registerSync();
    inheritPalette();
    watchPalette();
    render();
    takePending();
    // KB-PUB: link titles to their Kanban cards, and follow the cards' moves
    kbAutoLink();
    window.addEventListener("storage", function (e) {
      if (e.key !== KB_KEY) return;
      kbAutoLink();
      if (view.name === "title") renderPlan();
      else if (view.name === "list") render();
    });
  }
  boot();
})();
