// ============================================================
// orOS CRM — App logic (v1.4.0)
// A small customer book for a freelancer or a small business:
//   - customers (company or person) with ΑΦΜ / ΔΟΥ / profession,
//     status lead / active / past, tags, a star, notes
//   - people linked from Contacts (read-only, shown live) or kept
//     here by name; open in Contacts, add to Contacts (prefill)
//   - history of contact (call, email, meeting, message, note)
//   - follow-ups with an agenda (late / today / next 7 days),
//     reminders through the shell inbox (shell crmCheckTick, also
//     with the app closed), rows in Today and in the Calendar,
//     "Send to To-Do" (BR-TD-ADD)
//   - a pipeline of deals: value, stage, probability, won / lost;
//     own stages (rename, reorder, add, hide) in Settings
//   - a dashboard; CSV export, JSON backup / restore (merge)
//   - a contact form for the user's website (crm/webform.js): the
//     messages arrive through the orOS relay as leads
// Data:
//   - synced slice "crm" (oros-crm-data): every list LWW per id +
//     tombstones; merge = OrosCrmCore.merge (R5, R17, R26)
//   - device-local (R10): oros-crm-prefs (tab, open customer,
//     filters, sort, sub-tab, pipeline stage on phones); the shell
//     keeps oros-crm-notified (follow-ups already announced);
//     oros-crm-wf { dev, last } (crm/webform.js)
// Sections:
//   1. Constants, i18n, helpers
//   2. Storage + prefs
//   3. Mutations (Undo on every delete)
//   4. Other apps: Contacts, Mail, Maps, To-Do
//   5. Customers list
//   6. Customer page
//   7. Pipeline
//   8. Agenda
//   9. Dashboard
//  10. Editors: customer, person, deal, contact log, follow-up
//  11. Settings, tags, export / import
//  12. Dialogs + toasts
//  13. Keyboard (Contract Β) + deep link (+ Today's "Done")
//  14. Sync slice + palette
//  15. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var C = window.OrosCrmCore;
  var CS = window.OrosCrmContactSync || null;   // CT-CRM (crm/contactsync.js)
  var LK = window.OrosCrmLinks || null;   // partners across apps (links.js)
  var STORAGE_KEY  = "oros-crm-data";
  var PREFS_KEY    = "oros-crm-prefs";
  var CONTACTS_KEY = "oros-contacts-data";
  var COLORS = ["#e06c75", "#ecc75f", "#87cf3e", "#4fc4cf", "#6d4aff", "#e09ecf", "#f28c5a", "#9aa4b0"];
  var DAY_MS = 86400000;
  var LIST_CAP = 200;

  // ---------- 1. Constants, i18n, helpers ----------
  // orosI18n (../i18n.js): the full language code, a pack language included.
  function appLang() {
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") ||
              (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = appLang();
  var LOCALE = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");

  var STRINGS = {
    en: {
      "app": "CRM",
      "tab.cust": "Customers", "tab.pipe": "Pipeline", "tab.agenda": "Agenda", "tab.dash": "Dashboard",
      "btn.add": "Add", "btn.settings": "Settings", "btn.back": "Customers",
      "add.cust": "New customer", "add.deal": "New deal", "add.fup": "New follow-up", "add.log": "Log a contact",
      "q.ph": "Search customers…",
      "sort.name": "Name", "sort.last": "Last contact", "sort.next": "Next follow-up", "sort.value": "Open value",
      "f.all": "All", "f.lead": "Leads", "f.active": "Active", "f.past": "Past", "f.star": "Starred", "f.forgot": "Not contacted",
      "st.lead": "Lead", "st.active": "Active", "st.past": "Past",
      "kind.co": "Company", "kind.person": "Person",
      "empty.first": "Keep your customers, what you said to them, what you promised and the deals you are working on, all in one place.",
      "empty.first.btn": "Add your first customer",
      "empty.list": "No customer matches.",
      "empty.pick": "Pick a customer from the list.",
      "more": "{n} more: refine the search to see them.",
      "last.never": "no contact yet", "last.today": "contacted today", "last.yday": "contacted yesterday",
      "last.days": "contacted {n} days ago", "last.date": "contacted {d}",
      "next": "next: {d}",
      "act.call": "Call", "act.mail": "Email", "act.map": "Map", "act.log": "Log contact", "act.fup": "Follow-up", "act.deal": "Deal", "act.sendApp": "Send to an app…",
      "k.call": "Call", "k.mail": "Email", "k.meet": "Meeting", "k.msg": "Message", "k.note": "Note",
      "sec.info": "Details", "sec.people": "People", "sec.notes": "Notes",
      "sec.ctdiff": "Different in Contacts",
      "ctdiff.hint": "This customer and the linked contact are kept in sync. These details differed before the link: pick the one both keep.",
      "ctdiff.crm": "Here: {v}", "ctdiff.ct": "Contact: {v}", "ctdiff.empty": "(empty)",
      "ctdiff.keepCrm": "Keep this", "ctdiff.keepCt": "Keep the contact's", "ctdiff.done": "Kept: {f}",
      "role.cust": "Customer", "role.sup": "Supplier", "role.shop": "Consignment shop", "role.auth": "Author / contributor", "role.assoc": "Associate",
      "fr.cust": "Customers", "fr.sup": "Suppliers", "fr.shop": "Shops", "fr.auth": "Authors", "fr.assoc": "Associates",
      "ed.roles": "Role", "ed.rolesHint": "More than one is fine.",
      "sec.links": "In other apps", "links.add": "+ Link",
      "sec.items": "Cards, notes and files", "it.kb": "Kanban card", "it.nt": "Notes page", "it.ly": "Layout document", "it.at": "Atelier design",
      "links.none": "Not linked yet to a supplier, a consignment shop, a client or a title in another app.",
      "lk.sup": "Stock · supplier", "lk.wh": "Stock · consignment shop", "lk.tsc": "Work hours · client", "lk.inv": "Billing · client",
      "lk.pub": "Publishing · titles: {n}", "lk.gone": "No longer there", "lk.auto": "set in Publishing", "lk.unlink": "Unlink",
      "lk.title": "Link {name}", "lk.hint": "Records of Stock, Work hours, Billing and Publishing. Linking changes nothing in those apps.",
      "lk.q": "Search", "lk.empty": "Nothing to link: no suppliers, consignment shops, clients or Publishing people on this device yet.",
      "lk.why.afm": "same VAT no.", "lk.why.email": "same email", "lk.why.name": "same name", "lk.owner": "linked to {name}",
      "lk.link": "Link", "lk.done": "Linked: {name}", "lk.undone": "Unlinked: {name}",
      "set.match": "Find matches in other apps",
      "mt.hint": "Records in other apps that look like your customers. Nothing is linked until you tap.",
      "mt.pairs": "Likely the same", "mt.all": "Link all ({n})", "mt.loose": "Not here yet", "mt.new": "Add",
      "mt.none": "Nothing new to link.", "mt.added": "Added: {name}", "mt.linkedN": "Linked: {n}",
      "fact.afm": "VAT ID", "fact.doy": "Tax office", "fact.job": "Profession", "fact.addr": "Address", "fact.country": "Country",
      "fact.phone": "Phone", "fact.email": "Email", "fact.web": "Website", "fact.src": "Source", "fact.tags": "Tags", "fact.since": "Customer since",
      "afm.ok": "valid", "afm.bad": "check digit does not match",
      "people.add": "+ Person", "people.none": "No people yet. Link someone from Contacts or add a name.",
      "people.open": "Open in Contacts", "people.gone": "removed from Contacts",
      "sub.hist": "History", "sub.deals": "Deals", "sub.fups": "Follow-ups", "sub.docs": "Documents", "sub.ov": "Overview",
      "ov.none": "Nothing in other apps yet. Link this record's supplier, shop, client or titles under In other apps.",
      "ov.money": "Money", "ov.in": "Owes you {v}", "ov.overdue": "overdue {v}", "ov.out": "You owe {v}",
      "ov.outRoy": "royalties, statements: {n}", "ov.even": "Nothing open.", "ov.outBills": "received invoices: {n}",
      "ov.unbilled": "Settled, not invoiced: {n} · {v}", "ov.invoiceIt": "Invoice the settlement of {d}",
      "ov.budget": "Budget", "ov.budYear": "This year: income {i} · expenses {o}", "ov.budAll": "Entries: {n} · all time: income {i} · expenses {o}",
      "ov.bills": "Received invoices", "ov.billsOpen": "Still to pay: {v}", "ov.billsPaid": "All paid", "ov.billsN": "Invoices: {n} · latest {d}",
      "ov.shops": "Consignment", "ov.shopLine": "Products: {p} · pieces: {q} · {v} at sale price", "ov.shopEmpty": "Nothing on the shelf now",
      "ov.last": "Last settled {d}", "ov.never": "Not settled yet", "ov.due": "Settlement due since {d}",
      "ov.sups": "Orders", "ov.supLine": "Open orders: {n} · pieces to come: {q} · {v}", "ov.supNone": "No open orders",
      "ov.work": "Work", "ov.workLine": "Not billed yet: {h} · {v}", "ov.workNone": "Everything billed", "ov.h": "{n} h",
      "ov.pub": "Publishing", "ov.titles": "Titles: {n}", "ov.royDue": "Royalties due: {v}", "ov.adv": "Advance still to earn back: {v}",
      "ov.rel": "Relationship", "ov.deals": "Open deals: {n} · {v}", "ov.open": "Open",
      "rs.sec": "Revenue Splitter",
      "rs.link": "Link beneficiary",
      "rs.change": "Change",
      "rs.refresh": "Refresh",
      "rs.hint": "Is this partner a beneficiary in your shop's Revenue Splitter? Once linked, this card shows what is still to pay out, this year's sales of the titles and stock.",
      "rs.reading": "Reading from {shop}…",
      "rs.owed": "Still to pay out: {v}",
      "rs.parts": "Sales share {s} · other income {i} · paid {p}",
      "rs.month": "This month: beneficiary's share {v}",
      "rs.copies": "Copies this year (Revenue Splitter register): {n} titles", "rs.noCopies": "No copies in the register this year.",
      "rs.cpOut": "{n} out", "rs.cpBack": "{n} back",
      "rs.ck.promo": "promotion", "rs.ck.review": "review", "rs.ck.legal": "legal deposit", "rs.ck.author_free": "author, free",
      "rs.ck.author_buy": "author, bought", "rs.ck.damaged": "damaged", "rs.ck.return": "returned",
      "rs.year": "This year: {n} titles sold · beneficiary's share {v}",
      "rs.noTitles": "None of the titles sold this year.",
      "rs.sold": "sold {q}",
      "rs.free": "free {n}",
      "rs.share": "share {v} ({p}%)",
      "rs.stock": "stock {n}",
      "rs.out": "out of stock",
      "rs.more": "And {n} more titles.",
      "rs.missing": "No longer in the shop's Revenue Splitter: {names}",
      "rs.src": "From {shop} as {names}, read just now. Not part of Money and not stored in orOS.",
      "rs.err.notfound": "{shop} doesn't answer for Revenue Splitter: it needs Revenue Splitter 1.11 or newer.",
      "rs.err.auth": "{shop} refused the key. Check it in Settings › Connected services (the key's user must be able to manage WooCommerce).",
      "rs.err.keys": "This device doesn't have the key of {shop} yet. Enter it in Settings › Connected services.",
      "rs.err.offline": "You're offline: Revenue Splitter shows when you're online.",
      "rs.err.other": "Couldn't reach {shop}. Try Refresh later.",
      "rs.pick": "Revenue Splitter: {name}",
      "rs.pickHint": "The beneficiaries as they are named in the shop's splits. Tap a name to link or unlink it. Nothing changes in the shop.",
      "rs.shop": "Shop",
      "rs.why.name": "same name",
      "rs.why.person": "a person of this record",
      "rs.linked": "linked",
      "rs.none": "The shop's Revenue Splitter has no beneficiaries yet.",
      "rs.done": "Linked: {name}",
      "rs.undone": "Unlinked: {name}",
      "rs.max": "At most 5 names per partner.",
      "ac.bill": "+ Received invoice", "ac.order": "+ Order", "ac.settle": "Settlement", "ac.hours": "Hours", "ac.roy": "Royalties", "ac.folder": "Folder",
      "ct.sec": "Contracts", "ct.add": "+ Contract", "ct.none": "No contracts. Add one to keep its end day and be reminded in time.",
      "ct.new": "New contract", "ct.edit": "Contract", "ct.t": "Title", "ct.tPh": "Consignment agreement", "ct.from": "Starts", "ct.to": "Ends",
      "ct.rem": "Remind me", "ct.remN": "{n} days before the end", "ct.rem0": "On the last day", "ct.val": "Value ({c})", "ct.note": "Note",
      "ct.file": "File", "ct.attach": "Attach a file…", "ct.openFile": "Open the file", "ct.detach": "Detach (the file stays in Files)", "ct.pending": "Saved to Files on Save: {n}", "ct.unpick": "Don't attach",
      "ct.until": "Until {d}", "ct.noEnd": "No end day", "ct.soon": "Ends {d}", "ct.ended": "Ended {d}", "ct.fromD": "from {d}",
      "ct.fup": "Contract ends: {t} ({d})", "ct.fupHint": "With an end day, a follow-up reminds you in Agenda, Today, Calendar and notifications.",
      "ct.toBad": "The end is before the start.",
      "tab.ctr": "Contracts",
      "cx.f.needs": "Need a decision", "cx.f.soon": "Ending soon", "cx.f.ended": "Ended", "cx.f.term": "Ended by agreement", "cx.f.all": "All",
      "cx.empty": "No contracts here.", "cx.emptyAll": "No contracts yet. Add one on a partner's card: its end day then shows in Publishing, Calendar, Today and here.",
      "cx.st.soon": "Ends {d} · in {n} days", "cx.st.today": "Ends today", "cx.st.ended": "Ended {d} · no decision yet", "cx.st.term": "Ended by agreement {d}", "cx.st.snz": "decision on {d}",
      "cx.fmt": "Format", "cx.fmt.p": "Print", "cx.fmt.e": "Digital", "cx.fmt.auto": "From the title: {f}", "cx.fmt.none": "Not set",
      "cx.ti": "Publishing title", "cx.ti.auto": "Found by name: {t}", "cx.ti.none": "No title", "cx.ti.noApp": "Open Publishing once on this device to pick a title.",
      "cx.renew3": "Renew +3 years", "cx.renew5": "Renew +5 years", "cx.renewD": "Renew until…", "cx.post7": "Put off the decision 7 days", "cx.post30": "Put off the decision 30 days", "cx.postD": "Put off the decision until…",
      "cx.end": "End by agreement…", "cx.reopen": "It runs again", "cx.mail": "Email {name}", "cx.call": "Call {name}", "cx.file": "Open the contract file", "cx.task": "Kanban card", "cx.note": "Note…",
      "cx.edit": "Edit the contract", "cx.partner": "Partner card", "cx.hist": "History",
      "cx.st.perp": "Digital, for ever under its CC licence", "rt.chip": "Rights", "rt.sold": "On sale with no running right", "rt.soldHint": "A format linked to a shop product in Publishing whose contract has ended, was ended by agreement or does not cover it.",
      "rt.free": "Free, under CC", "rt.freeHint": "Free releases under CC BY-NC-SA with no running contract. Usually fine; ask a lawyer when unsure.",
      "rt.unrel": "Rights with no release", "rt.unrelHint": "A running contract grants it, and the title has no such format in Publishing.",
      "rt.renew": "Renewal decisions within 90 days", "rt.all": "All titles", "rt.none": "Nothing here.",
      "rt.noPub": "Rights are matched to Publishing's titles. Open Publishing on this device once to see them here.",
      "rt.left": "{n} contracts without rights recorded · {u} not matched to a Publishing title",
      "rt.legend": "✓ granted · ± with consent · ○ free only · – not mentioned or not recorded",
      "rt.f.p": "Print", "rt.f.e": "E-book", "rt.f.a": "Audiobook", "rt.paid": "{v} · product {id}", "rt.gratis": "free · product {id}",
      "rt.after.so": "stock may be sold for {n} months after the end", "rt.after.no": "no sell-off after the end", "rt.after.ext": "extension only by mutual agreement",
      "rt.r.print": "Print", "rt.r.ebook": "E-book", "rt.r.audio": "Audio", "rt.r.transl": "Translation", "rt.r.adapt": "Stage, film, TV", "rt.r.merch": "Merchandise", "rt.r.free": "Free digital posting", "rt.r.promo": "Excerpts, promotion",
      "rt.s.granted": "granted", "rt.s.consent": "with consent", "rt.s.free": "free only", "rt.s.none": "not mentioned",
      "rt.sec": "Rights", "rt.unset": "No rights recorded yet. Claude fills them in from the contracts through orOS Gate, or the Assistant does.",
      "rt.tpl": "Template {v}", "rt.g.all": "every economic right", "rt.g.excl": "exclusive licence", "rt.g.free": "free digital posting only",
      "rt.cov": "Covers: {v}", "rt.cov.p": "print", "rt.cov.e": "digital", "rt.ter.gr": "Greece", "rt.ter.none": "no territory set",
      "rt.so": "sell-off {n} months", "rt.cd": "sales stop within {n} days", "rt.ext": "extension by agreement",
      "rt.cc": "CC BY-NC-SA", "rt.ccp": "CC BY-NC-SA, for ever", "rt.rev": "rights return if out of print",
      "rt.src.pdf": "read from the PDF", "rt.src.oral": "oral agreement", "rt.src.lost": "the paper is not found", "rt.chk": "checked {d}",
      "cx.h.renew": "Renewed until {v} (was {p})", "cx.h.post": "Decision put off to {v}", "cx.h.end": "Ended by agreement {v}", "cx.h.reopen": "Runs again", "cx.h.note": "Note", "cx.h.mail": "Email drafted", "cx.h.call": "Called", "cx.h.task": "Kanban card made",
      "cx.endT": "End «{t}» by agreement", "cx.endD": "Ended on", "cx.endN": "Note (optional)", "cx.endOk": "End it",
      "cx.renewT": "Renew «{t}» until", "cx.postT": "Put off the decision on «{t}» until", "cx.dayBad": "Pick a day after today.", "cx.renewBad": "The new end must come after {d}.", "cx.ok": "OK",
      "cx.noteT": "Note on «{t}»",
      "cx.mailS": "Our contract for «{b}»", "cx.mailB": "Hello {name},\n\nour contract for «{b}»{f} ends on {d}. Shall we renew it?\n\n", "cx.mailBEnded": "Hello {name},\n\nour contract for «{b}»{f} ended on {d}. Shall we renew it?\n\n",
      "cx.taskT": "Contract «{b}»{f}: decision by {d}",
      "cx.toast.renew": "Renewed until {d}", "cx.toast.post": "Decision put off to {d}", "cx.toast.end": "Ended by agreement", "cx.toast.reopen": "The contract runs again", "cx.toast.note": "Note kept",
      "cx.portal": "Send to the shop…", "cx.portalT": "Send the end days to the shop", "cx.portalHint": "The shop's Revenue Splitter (1.14.2 or later) shows each creator their own contracts in the Author Portal. Only names, titles, formats, days and states are sent: never a note, a value or a file. The shop's list is replaced by this one.",
      "cx.portalShop": "Shop", "cx.portalSend": "Send {n}", "cx.portalOk": "Sent to the shop: {n} contracts", "cx.portalSkip": "Sent: {n}, not taken: {s}", "cx.portalNone": "Add your shop in Settings › Connected services first.", "cx.portalOld": "{shop}: its Revenue Splitter does not take contracts yet (1.14.2 or later is needed).",
      "rc.none": "No contract to send to this shop: link a partner to a Revenue Splitter beneficiary on their card (Overview › Revenue Splitter), and give the contract a start day.",
      "rc.n": "Contracts for this shop: {n}",
      "rc.left.nolink": "Not sent, the partner is not linked to Revenue Splitter: {t}",
      "rc.left.nofrom": "Not sent, it has no start day: {t}",
      "rc.wkOn": "{shop} has a contracts key: every change is sent on its own.",
      "rc.wkOff": "{shop} has no contracts key on this device yet. Make one in WordPress (Noxpress › RS Συμφωνητικά) and add it in Settings › Connected services › Contracts key.",
      "rc.sending": "Sending…",
      "rc.done": "Sent at {time}: the shop saved {n}.",
      "rc.skipped": "The shop did not take these (check the beneficiary's name on the partner's card):",
      "rc.why.bad_id": "bad id",
      "rc.why.duplicate_id": "id twice",
      "rc.why.unknown_beneficiary": "no such beneficiary in Revenue Splitter",
      "rc.why.bad_title": "bad title",
      "rc.why.bad_fmt": "bad format",
      "rc.why.bad_date": "bad day",
      "rc.why.bad_state": "bad state",
      "rc.why.bad_renewed": "bad renewal days",
      "rc.why.bad_item": "not readable",
      "rc.err.auth": "{shop} refused the contracts key. Make a new one in WordPress (Noxpress › RS Συμφωνητικά) and replace it in Settings › Connected services.",
      "rc.err.rskey": "{shop} has no contracts key on this device. Make one in WordPress (Noxpress › RS Συμφωνητικά) and add it in Settings › Connected services › Contracts key.",
      "rc.err.busy": "{shop} asked to wait a little (too many tries). Try again in a few minutes.",
      "rc.err.offline": "You are offline. Try again when you are connected.",
      "rc.err.keys": "The keys of {shop} are not on this device (Settings › Connected services).",
      "rc.err.other": "Could not reach {shop}. Try again later.",
      "rc.err.big": "The list is too long for the orOS relay (about 256 KB), and {shop} did not answer orOS directly. Lists this long need the shop to accept orOS straight from the browser (CORS for useoros.online on the site).",
      "rc.autoFail": "The contracts were not sent to {shop}. See Contracts › Send to the shop.",
      "rc.autoSkip": "{shop} did not take {n} contracts. See Contracts › Send to the shop.",
      "rc.rqLeft": "Renewal requests for a beneficiary no partner here is linked to:",
      "rq.fup": "Renewal request: {t}",
      "rq.act": "Asked in the Author Portal to talk about a renewal of «{t}».",
      "rq.untitled": "a contract",
      "rq.toast": "Renewal requests from the Author Portal: {n} (in Agenda)",
      "rq.noWrite": "{shop} refused the contracts key, so the renewal requests could not be marked as read. Replace the key in Settings › Connected services.",
      "pf.fupBio": "Update the creator page: {n}",
      "pf.fupCopies": "Author copies: {q} × «{t}»",
      "pf.actBio": "Asked in the Author Portal for a new text on their page:",
      "pf.actCopies": "Asked in the Author Portal for {q} author copies of «{t}».",
      "pf.links": "Links:",
      "pf.photo": "A photo came with the request.",
      "pf.photoFile": "Photo {d}", "pf.photoAlt": "The creator's new photo", "pf.photoBig": "The photo is too large for the orOS relay and the shop could not be reached directly. Open the request on the site.", "pf.photoBad": "The photo is not a JPEG, PNG or WebP picture, so orOS did not open it.", "pf.photoNone": "The photo could not be read right now.", "pf.photoSave": "Save to the partner's folder", "pf.photoSaved": "Saved in the partner's folder.",
      "pf.note": "Note:",
      "pf.toast": "Creator requests from the Author Portal: {n} (in Agenda)",
      "pf.left": "Creator requests for a beneficiary no partner here is linked to:",
      "pf.noWrite": "{shop} refused the contracts key, so the creator requests could not be marked. Replace the key in Settings › Connected services.",
      "pf.dlgT": "Answer the creator",
      "pf.dlgHint": "The creator reads this in the Author Portal. If you close this window, «Done» goes with the reply shown.",
      "pf.result": "Result",
      "pf.done": "Done",
      "pf.declined": "Declined",
      "pf.reply": "Reply (up to 500 characters)",
      "pf.later": "Later",
      "pf.send": "Send",
      "pf.defBio": "Your page has been updated. Thank you!",
      "pf.defCopies": "Your author copies are on their way.",
      "dt.fup": "Check the details {n} sent from the Author Portal",
      "dt.head": "Sent new details from the Author Portal (a proposal until you apply it):",
      "dt.cleared": "(cleared)",
      "dt.pay": "The payment details changed.",
      "dt.toast": "Creator details from the Author Portal: {n} (in Agenda)",
      "dt.left": "Details requests for a beneficiary no partner here is linked to:",
      "dt.noWrite": "{shop} refused the contracts key, so the details requests could not be marked. Replace the key in Settings › Connected services.",
      "dt.view": "Check the details",
      "dt.dlgT": "Details from the Author Portal",
      "dt.loading": "Reading the request from the shop…",
      "dt.gone": "This request is no longer waiting on the shop (it was applied or declined there), or the shop could not be reached right now.",
      "dt.colNow": "In orOS now", "dt.colNew": "New",
      "dt.to.ct": "Goes to Contacts (the birthday also shows in Calendar, on your devices only)",
      "dt.to.crm": "Goes to CRM (hidden values stay masked on the card)",
      "dt.to.nl": "Goes to Newsletter",
      "dt.show": "Show hidden values", "dt.hide": "Hide values",
      "dt.empty": "—",
      "dt.nlList": "Newsletter list",
      "dt.nlPick": "Choose a list",
      "dt.reply": "Reply to the creator (up to 500 characters)",
      "dt.defApply": "Thank you, your details are updated.",
      "dt.hint": "Apply writes the new details in orOS, and the shop then keeps them in the portal. Decline changes nothing; the creator reads your reply.",
      "dt.apply": "Apply", "dt.decline": "Decline", "dt.later": "Later",
      "dt.ansDone": "Details from the Author Portal applied.",
      "dt.ansDecl": "Details from the Author Portal declined.",
      "dt.noShell": "Contacts and Newsletter are updated only with CRM open inside orOS; here only CRM changes.",
      "dt.res.crm": "CRM updated",
      "dt.res.ct.ok": "Contacts updated", "dt.res.ct.same": "Contacts already had them", "dt.res.ct.noapp": "Contacts not updated: open Contacts once on this device first",
      "dt.res.ct.gone": "Contacts not updated: the linked contact was deleted", "dt.res.ct.err": "Contacts could not be saved",
      "dt.res.nl.sub": "Newsletter: subscribed", "dt.res.nl.again": "Newsletter: back on the list", "dt.res.nl.unsub": "Newsletter: unsubscribed",
      "dt.res.nl.same": "Newsletter: nothing to change", "dt.res.nl.nolist": "Newsletter: no list chosen, nothing changed",
      "dt.res.nl.noemail": "Newsletter: this partner has no e-mail, nothing changed",
      "dt.res.nl.left": "Newsletter: the address bounced or complained earlier, so it was not added",
      "dt.res.nl.supp": "Newsletter: the address was deleted for good earlier, so it was not added",
      "dt.res.nl.noapp": "Newsletter not updated: open Newsletter once on this device first", "dt.res.nl.err": "Newsletter could not be saved",
      "dt.cdSec": "Details from the Author Portal",
      "dt.grp.who": "Person", "dt.grp.addr": "Address", "dt.grp.phone": "Phones", "dt.grp.tax": "Tax", "dt.grp.pay": "Payment",
      "dt.grp.reg": "Registries", "dt.grp.social": "Social and website", "dt.grp.nl": "Newsletter",
      "dt.pm.iban": "Bank transfer (IBAN)", "dt.pm.iris": "IRIS", "dt.pm.other": "Other",
      "dt.nl.yes": "Yes", "dt.nl.no": "No",
      "dtf.birth_date": "Date of birth", "dtf.first_name": "First name", "dtf.last_name": "Last name", "dtf.father_name": "Father's name",
      "dtf.street": "Street and number", "dtf.city": "City", "dtf.area": "Area", "dtf.postcode": "Postcode",
      "dtf.phone_land": "Landline", "dtf.phone_mobile": "Mobile", "dtf.viber": "Viber", "dtf.occupation": "Occupation",
      "dtf.afm": "Tax number (ΑΦΜ)", "dtf.doy": "Tax office (ΔΟΥ)", "dtf.pay_method": "Payment method", "dtf.iban": "IBAN",
      "dtf.bank": "Bank", "dtf.iban_holder": "Account holder", "dtf.iris": "IRIS", "dtf.pay_note": "Payment note",
      "dtf.reg_nlg": "National Library of Greece", "dtf.reg_biblionet": "Biblionet", "dtf.reg_osdel": "OSDEL", "dtf.reg_goodreads": "Goodreads",
      "dtf.facebook": "Facebook", "dtf.instagram": "Instagram", "dtf.tiktok": "TikTok", "dtf.youtube": "YouTube", "dtf.spotify": "Spotify",
      "dtf.other_social": "Other social network", "dtf.website": "Website", "dtf.newsletter": "Newsletter",
      "dt.preT": "Fill the portal's forms from orOS",
      "dt.preHint": "Sends what orOS knows about each linked creator (name, address, phones, tax and payment details, registries, links), so their form in the Author Portal starts filled in. Check first: nothing is saved then.",
      "dt.preOver": "Also replace what creators already filled in",
      "dt.preCheck": "Check (nothing is saved)",
      "dt.preSend": "Fill the forms",
      "dt.preN": "Creators with details to send: {n}",
      "dt.preNone": "No linked creator has details in orOS yet.",
      "dt.preAsk": "Send the details of {n} creators to {shop}? They will see them in the Author Portal.",
      "dt.preDone": "{shop} saved the details: {r}",
      "dt.preDry": "{shop} would save: {r}",
      "dt.preErr": "{shop} did not take the details.",
      "dt.preOld": "{shop} has no details forms yet (Revenue Splitter before 1.31).",
      "dt.preRes": "{ok} of {n} creators, new fields: {set}, fields the creators had already filled in: {skip}",
      "dt.preBad": "Not taken, because a value was refused (nothing was set for them): {names}",
      "dt.preUnk": "Names the portal does not know: {names}",
      "dt.preKey": "Saved details the portal cannot read with its current key: {names}",
      "dt.preHave": "The portal already has details for {have} of the {n} creators.",
      "pf.ansDone": "Answer in the Author Portal (done):",
      "pf.ansDecl": "Answer in the Author Portal (declined):",
      "pf.view": "See the request",
      "pf.viewT": "Request from the Author Portal",
      "pf.loading": "Reading the request from the shop…",
      "pf.gone": "The request could not be read from the shop (no connection, no contracts key, or Revenue Splitter before 1.18).",
      "pf.new": "New text",
      "pf.was": "Text on the page now",
      "pf.copy": "Copy",
      "pf.copied": "Copied",
      "pf.closed.done": "Closed as done",
      "pf.closed.declined": "Closed as declined",
      "pf.bioFile": "Page text request {d}.txt",
      "pd.open": "Production stage…",
      "pd.title": "Production stage in the Author Portal",
      "pd.hint": "Revenue Splitter (1.18.0 or later) shows each creator the stage of their work. Only the cards you tick go, with their phase, the release day from Publishing and the text after a line «For the creator:» in the card's notes. Nothing else from the card.",
      "pd.board": "Kanban board",
      "pd.off": "Off",
      "pd.offHint": "Pick the board whose columns are the production stages.",
      "pd.noBoard": "That board is not on this device (renamed or archived?).",
      "pd.n": "{n} rows go to the shop ({c} cards ticked).",
      "pd.phase": "Phase {n}",
      "pd.noPhase": "no phase yet",
      "pd.inherit": "Like the column before",
      "pd.map": "Columns and phases",
      "pd.ph1": "Evaluation and agreement",
      "pd.ph2": "Editing",
      "pd.ph3": "Illustration and cover",
      "pd.ph4": "Typesetting",
      "pd.ph5": "Proofs and final check",
      "pd.ph6": "Production and printing",
      "pd.ph7": "Release",
      "pd.left": "Ticked cards that do not go:",
      "pd.why.noben": "no creator linked (link the card in the partner's «Cards, notes and files», or the title's author in Publishing, and the partner to Revenue Splitter)",
      "pd.why.badid": "the card's id cannot be sent",
      "pd.why.notitle": "the card has no title",
      "pd.why.old": "released more than 30 days ago",
      "pd.why.max": "over 500 rows",
      "pd.send": "Send now ({n})",
      "pd.done": "The shop saved {n} rows at {time}.",
      "pd.old": "{shop} does not take the production stage yet: Revenue Splitter 1.18.0 or later is needed.",
      "pd.old2": "{shop} does not take your own steps yet: Revenue Splitter 1.21.0 or later is needed.",
      "pd.why.done": "at a finish: the creator's bar is hidden until the next step",
      "pd.why.nostep": "no step before its column (mark the column, or one before it, as a step in Kanban › column settings)",
      "pd.v2": "Your own steps are on: the Kanban columns marked as steps (column settings › Author Portal) are the stages the creator sees, in their order, with your explanation. Tick a card in Kanban (card › Author Portal) to show it to its creator.",
      "pd.v2steps": "{board}: {n} steps",
      "pd.v2card": "{card} · step {i} of {n}: {step}",
      "pd.autoSkip": "{shop} skipped {n} production rows (CRM › Contracts › Production stage…).",
      "pd.autoFail": "The production stage could not be sent to {shop}.",
      "cx.set": "Contracts", "cx.lbl": "Calendar label for the end days", "cx.lbl.own": "CRM (its own chip)", "cx.kb": "Kanban board for contract cards", "cx.kbPh": "The board that is open",
      "toast.ctrDel": "Contract deleted", "toast.noDisk": "The orOS disk is not available here.", "toast.fileSaved": "Saved in Files: {p}", "toast.fileBig": "Up to 20 MB per file.",
      "act.inv": "Invoice", "act.quote": "Quote",
      "docs.inv": "Invoices", "docs.quote": "Quotes", "docs.allInv": "All in Billing",
      "docs.invNone": "No invoices yet. Invoices you issue with the Invoice button show up here.",
      "docs.quoteNone": "No quotes yet. Quotes for a client with this name or VAT ID show up here.",
      "docs.tot": "Invoiced {i} · paid {p}", "docs.open": "unpaid {v}", "docs.overdue": "overdue {v}",
      "ik.inv": "Invoice", "ik.rcpt": "Receipt", "ik.pro": "Proforma", "ik.cred": "Credit note", "ik.ext": "Recorded invoice",
      "is.void": "Cancelled", "is.pro": "Proforma", "is.credit": "Credit note", "is.paid": "Paid",
      "is.partial": "Partly paid", "is.overdue": "Overdue", "is.unpaid": "Unpaid",
      "qs.draft": "Draft", "qs.sent": "Sent", "qs.accepted": "Accepted", "qs.rejected": "Rejected", "qs.expired": "Expired",
      "deal.inv": "Invoice this deal", "deal.quote": "Quote for this deal",
      "toast.noInv": "The Billing app is not available.", "toast.noQuote": "Billing's Quotes are not available.",
      "toast.quoteCur": "Quote works in EUR or USD. Change the currency in CRM settings, or create the quote in Billing's Quotes.",
      "set.import": "Import customers (CSV)",
      "en.all": "Update customers from online sources", "en.one": "Update online",
      "en.empty": "No customer has an e-mail address, phone or website to look up.",
      "en.done": "{n} customer(s) updated", "en.link": "Link",
      "imp.title": "Import customers", "imp.new": "New customers: {n}", "imp.dup": "Already in CRM (skipped): {n}",
      "imp.noName": "Rows without a name (skipped): {n}", "imp.over": "Over the limit of {max} customers (skipped): {n}",
      "imp.tags": "New tags: {n}", "imp.more": "and {n} more", "imp.go": "Import {n}", "imp.none": "There is nothing new to import.",
      "imp.bad": "No name column found. The first row must hold column names such as Name, Company or First name.",
      "imp.done": "Imported {n} customers",
      "mail.subj": "Subject: {s}", "mail.noCust": "No customer has {email}. Add one, then log the email.",
      "tl.g.all": "All", "tl.g.crm": "Contacts", "tl.g.money": "Money", "tl.g.stock": "Stock", "tl.g.work": "Work", "tl.g.pub": "Publishing",
      "tl.won": "Deal won", "tl.lost": "Deal lost", "tl.inv": "Invoice issued", "tl.cred": "Credit note", "tl.pay": "Payment received",
      "tl.bill": "Invoice received", "tl.bpay": "You paid", "tl.po": "Order sent", "tl.recv": "Goods received", "tl.ship": "Delivered to the shop",
      "tl.settle": "Settlement", "tl.back": "Back from the shop", "tl.work": "Work", "tl.stmt": "Royalty statement", "tl.roy": "Royalties paid",
      "tl.bin": "Income", "tl.bout": "Expense", "tl.pcs": "{q} pcs", "tl.more": "Show more ({n})",
      "tl.app.crm": "CRM", "tl.app.invoices": "Invoices", "tl.app.stock": "Stock", "tl.app.timesheet": "Timesheet", "tl.app.publish": "Publishing", "tl.app.budget": "Budget",
      "hist.none": "Nothing logged yet.", "deals.none": "No deals yet.", "fups.none": "No follow-ups.",
      "fups.done": "Done", "hist.add": "+ Log", "deals.add": "+ Deal", "fups.add": "+ Follow-up",
      "stage.new": "New", "stage.contact": "Contacted", "stage.proposal": "Proposal", "stage.nego": "Negotiation",
      "stage.won": "Won", "stage.lost": "Lost",
      "pipe.open": "Open deals: {n}", "pipe.val": "Value {v}", "pipe.w": "Weighted {v}", "pipe.wonM": "Won this month {v}",
      "pipe.empty": "No deals yet. A deal is something you hope to sell: a project, an order, a contract.",
      "pipe.move": "Move to stage", "pipe.older": "{n} older",
      "pipe.prob": "{p}% chance",
      "ag.late": "Late", "ag.today": "Today", "ag.soon": "Next 7 days",
      "ag.empty": "Nothing to follow up. Add a follow-up from a customer's page, or with Add.",
      "ag.done": "Mark done", "ag.snooze1": "Tomorrow", "ag.snooze7": "In a week", "ag.edit": "Edit", "ag.todo": "Send to To-Do",
      "ag.delete": "Delete",
      "due.today": "today", "due.tomorrow": "tomorrow", "due.yday": "yesterday", "due.in": "in {n} days", "due.late": "{n} days late",
      "d.open": "Open pipeline", "d.openSub": "Deals: {n} · weighted {w}", "d.wonM": "Won this month", "d.wonY": "Won this year",
      "d.rate": "Win rate", "d.rateSub": "this year", "d.rateNone": "–", "d.late": "Late follow-ups", "d.today": "Due today",
      "d.forgot": "Not contacted", "d.forgotSub": "{n}+ days", "d.leads": "New leads", "d.leadsSub": "this month",
      "d.ctrOn": "Contracts in force", "d.ctrOnSub": "of {n}", "d.ctrNeeds": "Need a decision", "d.ctrNeedsSub": "{e} ended · {s} ending soon", "d.ctrNext": "Next end day", "d.ctrNone": "none ahead", "d.ctrList": "Contracts that need a decision", "d.ctrAll": "All contracts",
      "d.byStage": "Open deals by stage", "d.byStatus": "Customers", "d.forgotList": "Time to get in touch",
      "d.none": "Add customers and deals to see numbers here.",
      "d.unpaid": "Unpaid invoices", "d.unpaidSub": "overdue {v}", "d.unpaidNone": "nothing overdue",
      "ed.save": "Save", "ed.cancel": "Cancel", "ed.delete": "Delete", "ed.close": "Close",
      "ed.custNew": "New customer", "ed.custEdit": "Edit customer", "ed.kind": "Type", "ed.name": "Name",
      "ed.namePh.co": "Company name", "ed.namePh.person": "Full name", "ed.alias": "Trade name", "ed.status": "Status",
      "ed.star": "Starred", "ed.tags": "Tags", "ed.tagsManage": "Manage tags", "ed.afm": "VAT ID (ΑΦΜ)", "ed.doy": "Tax office (ΔΟΥ)",
      "ed.job": "Profession", "ed.addr": "Address", "ed.country": "Country", "ed.phone": "Phone", "ed.email": "Email",
      "ed.web": "Website", "ed.src": "Source", "ed.srcPh": "Referral, website, fair…", "ed.notes": "Notes",
      "ed.billing": "Billing details", "ed.contact": "Contact details",
      "ed.dupAfm": "Another customer has this VAT ID: {name}.", "ed.dupName": "Another customer has this name.",
      "ed.nameReq": "Give a name first.", "ed.asNewWho": "Contact person: {name}",
      "ed.personNew": "Add a person", "ed.personEdit": "Person", "ed.fromContacts": "From Contacts", "ed.byName": "Or by name",
      "ed.role": "Role", "ed.rolePh": "Accounts, decides, …", "ed.toContacts": "Add to Contacts",
      "ed.toContactsHint": "Opens Contacts with this person filled in; it is saved there only when you press Save.",
      "ed.pickContact": "Pick a contact", "ed.searchContacts": "Search contacts…", "ed.noContacts": "No contacts found.",
      "ed.linked": "Linked to Contacts: {name}", "ed.unlink": "Unlink",
      "ed.dealNew": "New deal", "ed.dealEdit": "Deal", "ed.cust": "Customer", "ed.title": "Title", "ed.titlePh": "Website redesign, 50 chairs…",
      "ed.value": "Value ({c})", "ed.stage": "Stage", "ed.prob": "Chance (%)", "ed.probPh": "{p} (stage default)",
      "ed.closeDay": "Expected close", "ed.why": "Why it was lost", "ed.titleReq": "Give the deal a title.",
      "ed.valBad": "That amount is not a number.",
      "ed.logNew": "Log a contact", "ed.logEdit": "Contact", "ed.when": "When", "ed.date": "Date", "ed.time": "Time",
      "ed.who": "With", "ed.whoNone": "—", "ed.deal": "Deal", "ed.dealNone": "No deal", "ed.text": "What was said",
      "ed.next": "Next follow-up", "ed.nextNone": "None", "ed.next3": "In 3 days", "ed.next7": "In a week", "ed.next14": "In 2 weeks",
      "ed.nextText": "Follow up",
      "ed.fupNew": "New follow-up", "ed.fupEdit": "Follow-up", "ed.fupText": "What to do", "ed.fupPh": "Call back about the offer…",
      "ed.fupDone": "Done", "ed.textReq": "Write what to do.", "ed.timeOpt": "Time (optional)",
      "ed.needCust": "Add a customer first.",
      "set.title": "Settings", "set.cur": "Currency", "set.forget": "\"Not contacted\" after", "set.days": "{n} days",
      "set.stages": "Pipeline stages",
      "stg.title": "Pipeline stages", "stg.hint": "Rename, reorder, add your own or hide the ones you do not use. The number is the default chance. Won and Lost stay as they are.",
      "stg.name": "Stage name", "stg.prob": "Default chance (%)", "stg.up": "Move up", "stg.down": "Move down",
      "stg.hide": "Hide", "stg.del": "Delete", "stg.show": "Show {name}", "stg.hiddenHead": "Hidden",
      "stg.newPh": "New stage", "stg.add": "Add", "stg.max": "Up to {n} open stages.",
      "stg.notEmpty": "{name} still has deals ({n}). Move them to another stage first.", "stg.last": "One open stage is needed.",
      "stg.hidden": "{name} hidden", "stg.deleted": "{name} deleted",
      "set.tags": "Tags", "set.export": "Export customers (CSV)", "set.sheet": "Open in Spreadsheet",
      "set.sheetCap": "Only the first {n} customers fit in one sheet", "set.backup": "Backup (JSON)", "set.restore": "Restore a backup",
      "set.osave": "orOS file (.oroscrm)", "set.oopen": "Open orOS file…", "set.ofolder": "Unzipped orOS folder…",
      "set.restoreHint": "A backup is merged into what you have: nothing here is deleted or overwritten by older copies.",
      "set.usage": "This app uses {kb} KB of the browser storage that all orOS apps share.",
      "tags.title": "Tags", "tags.new": "New tag", "tags.none": "No tags yet.", "tags.namePh": "Tag name",
      "tags.add": "Add", "tags.del": "Delete tag \"{name}\"? It is removed from every customer.",
      "toast.saved": "Saved", "toast.deleted": "Deleted", "toast.custDel": "{name} deleted", "toast.undo": "Undo",
      "toast.done": "Done: {text}", "toast.logIt": "Log it", "toast.moved": "Moved to {stage}",
      "toast.snoozed": "Moved to {d}", "toast.logged": "Logged", "toast.full": "The browser storage is full: this change was NOT saved.",
      "toast.restored": "Backup merged", "toast.badFile": "This is not a CRM backup.", "toast.exported": "Saved {name}",
      "toast.todo": "Sent to To-Do", "toast.gone": "This was deleted.",
      "confirm.cust": "Delete {name}? Its deals, history and follow-ups go with it.",
      "aria.star": "Star", "aria.edit": "Edit", "aria.more": "More", "aria.remove": "Remove",
      "unknown": "Unknown customer",
      "toast.already": "This follow-up is already done."
    },
    el: {
      "app": "Πελάτες",
      "tab.cust": "Πελάτες", "tab.pipe": "Pipeline", "tab.agenda": "Ατζέντα", "tab.dash": "Πίνακας",
      "btn.add": "Νέο", "btn.settings": "Ρυθμίσεις", "btn.back": "Πελάτες",
      "add.cust": "Νέος πελάτης", "add.deal": "Νέα ευκαιρία", "add.fup": "Νέο follow-up", "add.log": "Καταγραφή επικοινωνίας",
      "q.ph": "Αναζήτηση πελατών…",
      "sort.name": "Όνομα", "sort.last": "Τελευταία επαφή", "sort.next": "Επόμενο follow-up", "sort.value": "Ανοιχτή αξία",
      "f.all": "Όλοι", "f.lead": "Υποψήφιοι", "f.active": "Ενεργοί", "f.past": "Παλιοί", "f.star": "Με αστέρι", "f.forgot": "Χωρίς επαφή",
      "st.lead": "Υποψήφιος", "st.active": "Ενεργός", "st.past": "Παλιός",
      "kind.co": "Εταιρεία", "kind.person": "Ιδιώτης",
      "empty.first": "Οι πελάτες σου, τι τους είπες, τι τους υποσχέθηκες και οι δουλειές που κυνηγάς, όλα σε ένα μέρος.",
      "empty.first.btn": "Πρόσθεσε τον πρώτο πελάτη",
      "empty.list": "Κανένας πελάτης δεν ταιριάζει.",
      "empty.pick": "Διάλεξε έναν πελάτη από τη λίστα.",
      "more": "Άλλοι {n}: γράψε κάτι πιο συγκεκριμένο για να τους δεις.",
      "last.never": "καμία επαφή ακόμη", "last.today": "επαφή σήμερα", "last.yday": "επαφή χθες",
      "last.days": "επαφή πριν από {n} μέρες", "last.date": "επαφή {d}",
      "next": "επόμενο: {d}",
      "act.call": "Κλήση", "act.mail": "Email", "act.map": "Χάρτης", "act.log": "Καταγραφή", "act.fup": "Follow-up", "act.deal": "Ευκαιρία", "act.sendApp": "Στείλε σε εφαρμογή…",
      "k.call": "Κλήση", "k.mail": "Email", "k.meet": "Συνάντηση", "k.msg": "Μήνυμα", "k.note": "Σημείωση",
      "sec.info": "Στοιχεία", "sec.people": "Άνθρωποι", "sec.notes": "Σημειώσεις",
      "sec.ctdiff": "Διαφορές με τις Επαφές",
      "ctdiff.hint": "Ο πελάτης και η συνδεδεμένη επαφή συγχρονίζονται. Αυτά τα στοιχεία διέφεραν πριν τη σύνδεση: διάλεξε ποιο θα κρατήσουν και οι δύο.",
      "ctdiff.crm": "Εδώ: {v}", "ctdiff.ct": "Επαφή: {v}", "ctdiff.empty": "(κενό)",
      "ctdiff.keepCrm": "Κράτα αυτό", "ctdiff.keepCt": "Κράτα της επαφής", "ctdiff.done": "Κρατήθηκε: {f}",
      "role.cust": "Πελάτης", "role.sup": "Προμηθευτής", "role.shop": "Κατάστημα παρακαταθήκης", "role.auth": "Συγγραφέας / συντελεστής", "role.assoc": "Συνεργάτης",
      "fr.cust": "Πελάτες", "fr.sup": "Προμηθευτές", "fr.shop": "Καταστήματα", "fr.auth": "Συγγραφείς", "fr.assoc": "Συνεργάτες",
      "ed.roles": "Ρόλος", "ed.rolesHint": "Μπορείς να διαλέξεις περισσότερους από έναν.",
      "sec.links": "Σε άλλες εφαρμογές", "links.add": "+ Σύνδεση",
      "sec.items": "Κάρτες, σημειώσεις και αρχεία", "it.kb": "Κάρτα Kanban", "it.nt": "Σελίδα στις Σημειώσεις", "it.ly": "Έγγραφο Σελιδοποίησης", "it.at": "Σχέδιο στο Atelier",
      "links.none": "Δεν έχει συνδεθεί ακόμη με προμηθευτή, κατάστημα παρακαταθήκης, πελάτη ή τίτλο άλλης εφαρμογής.",
      "lk.sup": "Απόθεμα · προμηθευτής", "lk.wh": "Απόθεμα · κατάστημα παρακαταθήκης", "lk.tsc": "Ώρες εργασίας · πελάτης", "lk.inv": "Τιμολόγηση · πελάτης",
      "lk.pub": "Εκδόσεις · τίτλοι: {n}", "lk.gone": "Δεν υπάρχει πια", "lk.auto": "από τις Εκδόσεις", "lk.unlink": "Αποσύνδεση",
      "lk.title": "Σύνδεση: {name}", "lk.hint": "Εγγραφές από Απόθεμα, Ώρες εργασίας, Τιμολόγηση και Εκδόσεις. Η σύνδεση δεν αλλάζει τίποτα σε αυτές τις εφαρμογές.",
      "lk.q": "Αναζήτηση", "lk.empty": "Δεν υπάρχει κάτι για σύνδεση: ακόμη κανένας προμηθευτής, κατάστημα, πελάτης ή άνθρωπος των Εκδόσεων σε αυτή τη συσκευή.",
      "lk.why.afm": "ίδιο ΑΦΜ", "lk.why.email": "ίδιο email", "lk.why.name": "ίδιο όνομα", "lk.owner": "συνδεδεμένο με {name}",
      "lk.link": "Σύνδεση", "lk.done": "Συνδέθηκε: {name}", "lk.undone": "Αποσυνδέθηκε: {name}",
      "set.match": "Εύρεση αντιστοιχιών σε άλλες εφαρμογές",
      "mt.hint": "Εγγραφές άλλων εφαρμογών που μοιάζουν με πελάτες σου. Τίποτα δεν συνδέεται αν δεν το πατήσεις.",
      "mt.pairs": "Μάλλον οι ίδιοι", "mt.all": "Σύνδεση όλων ({n})", "mt.loose": "Δεν υπάρχουν ακόμη εδώ", "mt.new": "Προσθήκη",
      "mt.none": "Τίποτα νέο για σύνδεση.", "mt.added": "Προστέθηκε: {name}", "mt.linkedN": "Συνδέθηκαν: {n}",
      "fact.afm": "ΑΦΜ", "fact.doy": "ΔΟΥ", "fact.job": "Επάγγελμα", "fact.addr": "Διεύθυνση", "fact.country": "Χώρα",
      "fact.phone": "Τηλέφωνο", "fact.email": "Email", "fact.web": "Ιστότοπος", "fact.src": "Πηγή", "fact.tags": "Ετικέτες", "fact.since": "Πελάτης από",
      "afm.ok": "έγκυρο", "afm.bad": "το ψηφίο ελέγχου δεν ταιριάζει",
      "people.add": "+ Άνθρωπος", "people.none": "Κανένας ακόμη. Σύνδεσε κάποιον από τις Επαφές ή γράψε ένα όνομα.",
      "people.open": "Άνοιγμα στις Επαφές", "people.gone": "δεν υπάρχει πια στις Επαφές",
      "sub.hist": "Ιστορικό", "sub.deals": "Ευκαιρίες", "sub.fups": "Follow-ups", "sub.docs": "Έγγραφα", "sub.ov": "Σύνοψη",
      "ov.none": "Τίποτα σε άλλες εφαρμογές ακόμη. Σύνδεσε τον προμηθευτή, το κατάστημα, τον πελάτη ή τους τίτλους αυτής της εγγραφής στο «Σε άλλες εφαρμογές».",
      "ov.money": "Χρήματα", "ov.in": "Σου χρωστά {v}", "ov.overdue": "ληξιπρόθεσμα {v}", "ov.out": "Του χρωστάς {v}",
      "ov.outRoy": "δικαιώματα, εκκαθαρίσεις: {n}", "ov.even": "Τίποτα ανοιχτό.", "ov.outBills": "λαμβανόμενα τιμολόγια: {n}",
      "ov.unbilled": "Εκκαθαρίσεις χωρίς τιμολόγιο: {n} · {v}", "ov.invoiceIt": "Τιμολόγηση εκκαθάρισης {d}",
      "ov.budget": "Έσοδα & Έξοδα", "ov.budYear": "Φέτος: έσοδα {i} · έξοδα {o}", "ov.budAll": "Κινήσεις: {n} · συνολικά: έσοδα {i} · έξοδα {o}",
      "ov.bills": "Λαμβανόμενα τιμολόγια", "ov.billsOpen": "Μένουν να πληρωθούν: {v}", "ov.billsPaid": "Όλα πληρωμένα", "ov.billsN": "Τιμολόγια: {n} · τελευταίο {d}",
      "ov.shops": "Παρακαταθήκη", "ov.shopLine": "Προϊόντα: {p} · τεμάχια: {q} · {v} σε τιμή πώλησης", "ov.shopEmpty": "Τίποτα στο ράφι τώρα",
      "ov.last": "Τελευταία εκκαθάριση {d}", "ov.never": "Χωρίς εκκαθάριση ακόμη", "ov.due": "Εκκαθάριση οφείλεται από {d}",
      "ov.sups": "Παραγγελίες", "ov.supLine": "Ανοιχτές παραγγελίες: {n} · τεμάχια που έρχονται: {q} · {v}", "ov.supNone": "Καμία ανοιχτή παραγγελία",
      "ov.work": "Εργασία", "ov.workLine": "Δεν έχουν χρεωθεί: {h} · {v}", "ov.workNone": "Όλα χρεωμένα", "ov.h": "{n} ώρ.",
      "ov.pub": "Εκδόσεις", "ov.titles": "Τίτλοι: {n}", "ov.royDue": "Δικαιώματα προς πληρωμή: {v}", "ov.adv": "Προκαταβολή που δεν έχει καλυφθεί: {v}",
      "ov.rel": "Σχέση", "ov.deals": "Ανοιχτές ευκαιρίες: {n} · {v}", "ov.open": "Άνοιγμα",
      "rs.sec": "Revenue Splitter",
      "rs.link": "Σύνδεση με δικαιούχο",
      "rs.change": "Αλλαγή",
      "rs.refresh": "Ανανέωση",
      "rs.hint": "Είναι αυτός ο συνεργάτης δικαιούχος στο Revenue Splitter του καταστήματός σου; Με τη σύνδεση βλέπεις εδώ το υπόλοιπο προς πληρωμή, τις φετινές πωλήσεις των τίτλων και το στοκ.",
      "rs.reading": "Ανάγνωση από {shop}…",
      "rs.owed": "Υπόλοιπο προς πληρωμή: {v}",
      "rs.parts": "Μερίδιο πωλήσεων {s} · άλλα έσοδα {i} · πληρώθηκαν {p}",
      "rs.month": "Αυτόν τον μήνα: μερίδιο δικαιούχου {v}",
      "rs.copies": "Αντίτυπα φέτος (μητρώο του Revenue Splitter): {n} τίτλοι", "rs.noCopies": "Κανένα αντίτυπο στο μητρώο φέτος.",
      "rs.cpOut": "{n} βγήκαν", "rs.cpBack": "{n} επέστρεψαν",
      "rs.ck.promo": "προώθηση", "rs.ck.review": "κριτική", "rs.ck.legal": "νόμιμη κατάθεση", "rs.ck.author_free": "δημιουργός, δωρεάν",
      "rs.ck.author_buy": "δημιουργός, αγορά", "rs.ck.damaged": "φθαρμένα", "rs.ck.return": "επιστροφή",
      "rs.year": "Φέτος: {n} τίτλοι με πωλήσεις · μερίδιο δικαιούχου {v}",
      "rs.noTitles": "Κανένας από τους τίτλους δεν πουλήθηκε φέτος.",
      "rs.sold": "πωλήσεις {q}",
      "rs.free": "δωρεάν {n}",
      "rs.share": "μερίδιο {v} ({p}%)",
      "rs.stock": "στοκ {n}",
      "rs.out": "εξαντλημένο",
      "rs.more": "Και {n} ακόμη τίτλοι.",
      "rs.missing": "Δεν υπάρχουν πια στο Revenue Splitter του καταστήματος: {names}",
      "rs.src": "Από {shop} ως {names}, μόλις διαβάστηκε. Δεν μπαίνει στα Χρήματα και δεν αποθηκεύεται στο orOS.",
      "rs.err.notfound": "Το {shop} δεν απαντά για το Revenue Splitter: χρειάζεται Revenue Splitter 1.11 ή νεότερο.",
      "rs.err.auth": "Το {shop} απέρριψε το κλειδί. Έλεγξέ το στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες (ο χρήστης του κλειδιού πρέπει να διαχειρίζεται το WooCommerce).",
      "rs.err.keys": "Αυτή η συσκευή δεν έχει ακόμα το κλειδί του {shop}. Πέρασέ το στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "rs.err.offline": "Είσαι εκτός σύνδεσης: το Revenue Splitter φαίνεται όταν είσαι online.",
      "rs.err.other": "Δεν ήταν δυνατή η σύνδεση με το {shop}. Δοκίμασε Ανανέωση αργότερα.",
      "rs.pick": "Revenue Splitter: {name}",
      "rs.pickHint": "Οι δικαιούχοι όπως είναι γραμμένοι στα splits του καταστήματος. Πάτα ένα όνομα για σύνδεση ή αποσύνδεση. Στο κατάστημα δεν αλλάζει τίποτα.",
      "rs.shop": "Κατάστημα",
      "rs.why.name": "ίδιο όνομα",
      "rs.why.person": "άτομο αυτής της εγγραφής",
      "rs.linked": "συνδεδεμένο",
      "rs.none": "Το Revenue Splitter του καταστήματος δεν έχει ακόμα δικαιούχους.",
      "rs.done": "Συνδέθηκε: {name}",
      "rs.undone": "Αποσυνδέθηκε: {name}",
      "rs.max": "Έως 5 ονόματα ανά συνεργάτη.",
      "ac.bill": "+ Λαμβανόμενο τιμολόγιο", "ac.order": "+ Παραγγελία", "ac.settle": "Εκκαθάριση", "ac.hours": "Ώρες", "ac.roy": "Δικαιώματα", "ac.folder": "Φάκελος",
      "ct.sec": "Συμφωνητικά", "ct.add": "+ Συμφωνητικό", "ct.none": "Κανένα συμφωνητικό. Πρόσθεσε ένα για να κρατάς τη λήξη του και να σου θυμίζει εγκαίρως.",
      "ct.new": "Νέο συμφωνητικό", "ct.edit": "Συμφωνητικό", "ct.t": "Τίτλος", "ct.tPh": "Συμφωνητικό παρακαταθήκης", "ct.from": "Έναρξη", "ct.to": "Λήξη",
      "ct.rem": "Υπενθύμιση", "ct.remN": "{n} ημέρες πριν τη λήξη", "ct.rem0": "Την τελευταία ημέρα", "ct.val": "Αξία ({c})", "ct.note": "Σημείωση",
      "ct.file": "Αρχείο", "ct.attach": "Επισύναψη αρχείου…", "ct.openFile": "Άνοιγμα αρχείου", "ct.detach": "Αποσύνδεση (το αρχείο μένει στα Αρχεία)", "ct.pending": "Αποθηκεύεται στα Αρχεία με την Αποθήκευση: {n}", "ct.unpick": "Χωρίς αρχείο",
      "ct.until": "Έως {d}", "ct.noEnd": "Χωρίς λήξη", "ct.soon": "Λήγει {d}", "ct.ended": "Έληξε {d}", "ct.fromD": "από {d}",
      "ct.fup": "Λήξη συμφωνητικού: {t} ({d})", "ct.fupHint": "Με ημέρα λήξης, ένα follow-up σου το θυμίζει στην Ατζέντα, στο Σήμερα, στο Ημερολόγιο και στις ειδοποιήσεις.",
      "ct.toBad": "Η λήξη είναι πριν την έναρξη.",
      "tab.ctr": "Λήξεις",
      "cx.f.needs": "Θέλουν απόφαση", "cx.f.soon": "Λήγουν σύντομα", "cx.f.ended": "Έληξαν", "cx.f.term": "Λύθηκαν", "cx.f.all": "Όλα",
      "cx.empty": "Κανένα συμφωνητικό εδώ.", "cx.emptyAll": "Δεν υπάρχουν ακόμη συμφωνητικά. Πρόσθεσε ένα στην καρτέλα ενός συνεργάτη: η λήξη του θα φαίνεται στο Publishing, στο Ημερολόγιο, στο Σήμερα και εδώ.",
      "cx.st.soon": "Λήγει {d} · σε {n} ημέρες", "cx.st.today": "Λήγει σήμερα", "cx.st.ended": "Έληξε {d} · χωρίς απόφαση", "cx.st.term": "Λύθηκε {d}", "cx.st.snz": "απόφαση στις {d}",
      "cx.fmt": "Μορφή", "cx.fmt.p": "Έντυπο", "cx.fmt.e": "Ψηφιακό", "cx.fmt.auto": "Από τον τίτλο: {f}", "cx.fmt.none": "Χωρίς μορφή",
      "cx.ti": "Τίτλος στο Publishing", "cx.ti.auto": "Βρέθηκε από το όνομα: {t}", "cx.ti.none": "Χωρίς τίτλο", "cx.ti.noApp": "Άνοιξε μία φορά το Publishing σε αυτή τη συσκευή για να διαλέξεις τίτλο.",
      "cx.renew3": "Ανανέωση +3 έτη", "cx.renew5": "Ανανέωση +5 έτη", "cx.renewD": "Ανανέωση έως…", "cx.post7": "Αναβολή απόφασης 7 ημέρες", "cx.post30": "Αναβολή απόφασης 30 ημέρες", "cx.postD": "Αναβολή απόφασης έως…",
      "cx.end": "Λύση ή ακύρωση…", "cx.reopen": "Ισχύει ξανά", "cx.mail": "Email σε {name}", "cx.call": "Κλήση σε {name}", "cx.file": "Άνοιγμα αρχείου συμφωνητικού", "cx.task": "Κάρτα στο Kanban", "cx.note": "Σημείωση…",
      "cx.edit": "Επεξεργασία συμφωνητικού", "cx.partner": "Καρτέλα συνεργάτη", "cx.hist": "Ιστορικό",
      "cx.st.perp": "Ψηφιακό, αέναο με την άδεια CC", "rt.chip": "Δικαιώματα", "rt.sold": "Πουλιέται χωρίς ενεργό δικαίωμα", "rt.soldHint": "Μορφή συνδεδεμένη με προϊόν του καταστήματος στο Publishing, ενώ το συμφωνητικό της έληξε, λύθηκε ή δεν την καλύπτει.",
      "rt.free": "Δωρεάν, με CC", "rt.freeHint": "Δωρεάν εκδόσεις με CC BY-NC-SA χωρίς ενεργό συμφωνητικό. Συνήθως είναι εντάξει· αν έχεις αμφιβολία, ρώτα δικηγόρο.",
      "rt.unrel": "Δικαίωμα χωρίς έκδοση", "rt.unrelHint": "Ενεργό συμφωνητικό το παραχωρεί, αλλά ο τίτλος δεν έχει τέτοια μορφή στο Publishing.",
      "rt.renew": "Απόφαση ανανέωσης μέσα σε 90 μέρες", "rt.all": "Όλοι οι τίτλοι", "rt.none": "Τίποτα εδώ.",
      "rt.noPub": "Τα δικαιώματα αντιστοιχίζονται στους τίτλους του Publishing. Άνοιξε μία φορά το Publishing σε αυτή τη συσκευή για να φανούν εδώ.",
      "rt.left": "{n} συμφωνητικά χωρίς καταγεγραμμένα δικαιώματα · {u} χωρίς τίτλο στο Publishing",
      "rt.legend": "✓ παραχωρείται · ± με συναίνεση · ○ μόνο δωρεάν · – δεν αναφέρεται ή δεν έχει καταγραφεί",
      "rt.f.p": "Έντυπο", "rt.f.e": "Ebook", "rt.f.a": "Ηχητικό", "rt.paid": "{v} · προϊόν {id}", "rt.gratis": "δωρεάν · προϊόν {id}",
      "rt.after.so": "διάθεση αποθέματος {n} μήνες μετά τη λήξη", "rt.after.no": "χωρίς διάθεση αποθέματος μετά τη λήξη", "rt.after.ext": "επέκταση μόνο με αμοιβαία συμφωνία",
      "rt.r.print": "Έντυπο", "rt.r.ebook": "Ebook", "rt.r.audio": "Ηχητικό", "rt.r.transl": "Μετάφραση", "rt.r.adapt": "Θέατρο, κινηματογράφος, TV", "rt.r.merch": "Εμπορικά", "rt.r.free": "Δωρεάν ψηφιακή ανάρτηση", "rt.r.promo": "Αποσπάσματα, προώθηση",
      "rt.s.granted": "παραχωρείται", "rt.s.consent": "με συναίνεση", "rt.s.free": "μόνο δωρεάν", "rt.s.none": "δεν αναφέρεται",
      "rt.sec": "Δικαιώματα", "rt.unset": "Δεν έχουν καταγραφεί ακόμα δικαιώματα. Τα συμπληρώνει ο Claude από τα συμφωνητικά μέσω του orOS Gate, ή ο Βοηθός.",
      "rt.tpl": "Πρότυπο {v}", "rt.g.all": "όλα τα περιουσιακά δικαιώματα", "rt.g.excl": "αποκλειστική άδεια", "rt.g.free": "μόνο δωρεάν ψηφιακή ανάρτηση",
      "rt.cov": "Καλύπτει: {v}", "rt.cov.p": "έντυπο", "rt.cov.e": "ψηφιακό", "rt.ter.gr": "Ελλάδα", "rt.ter.none": "χωρίς περιοχή",
      "rt.so": "διάθεση αποθέματος {n} μήνες", "rt.cd": "παύση πωλήσεων σε {n} μέρες", "rt.ext": "επέκταση με συμφωνία",
      "rt.cc": "CC BY-NC-SA", "rt.ccp": "CC BY-NC-SA, για πάντα", "rt.rev": "επιστροφή δικαιωμάτων αν εξαντληθεί",
      "rt.src.pdf": "από το PDF", "rt.src.oral": "προφορική συμφωνία", "rt.src.lost": "το έντυπο δεν βρίσκεται", "rt.chk": "έλεγχος {d}",
      "cx.h.renew": "Ανανεώθηκε έως {v} (ήταν {p})", "cx.h.post": "Η απόφαση μετατέθηκε στις {v}", "cx.h.end": "Λύθηκε στις {v}", "cx.h.reopen": "Ισχύει ξανά", "cx.h.note": "Σημείωση", "cx.h.mail": "Πρόχειρο email", "cx.h.call": "Κλήση", "cx.h.task": "Κάρτα στο Kanban",
      "cx.endT": "Λύση «{t}»", "cx.endD": "Ημερομηνία λύσης", "cx.endN": "Σημείωση (προαιρετικά)", "cx.endOk": "Λύση",
      "cx.renewT": "Ανανέωση «{t}» έως", "cx.postT": "Αναβολή απόφασης για «{t}» έως", "cx.dayBad": "Διάλεξε ημερομηνία μετά τη σημερινή.", "cx.renewBad": "Η νέα λήξη πρέπει να είναι μετά τις {d}.", "cx.ok": "OK",
      "cx.noteT": "Σημείωση για «{t}»",
      "cx.mailS": "Το συμφωνητικό μας για «{b}»", "cx.mailB": "Γεια σου {name},\n\nτο συμφωνητικό μας για «{b}»{f} λήγει στις {d}. Θέλεις να το ανανεώσουμε;\n\n", "cx.mailBEnded": "Γεια σου {name},\n\nτο συμφωνητικό μας για «{b}»{f} έληξε στις {d}. Θέλεις να το ανανεώσουμε;\n\n",
      "cx.taskT": "Συμφωνητικό «{b}»{f}: απόφαση έως {d}",
      "cx.toast.renew": "Ανανεώθηκε έως {d}", "cx.toast.post": "Η απόφαση μετατέθηκε στις {d}", "cx.toast.end": "Το συμφωνητικό λύθηκε", "cx.toast.reopen": "Το συμφωνητικό ισχύει ξανά", "cx.toast.note": "Η σημείωση κρατήθηκε",
      "cx.portal": "Αποστολή στο site…", "cx.portalT": "Αποστολή των λήξεων στο site", "cx.portalHint": "Το Revenue Splitter του site (1.14.2 ή νεότερο) δείχνει σε κάθε δημιουργό τα δικά του συμφωνητικά στο Author Portal. Στέλνονται μόνο ονόματα, τίτλοι, μορφές, ημερομηνίες και καταστάσεις, ποτέ σημειώσεις, αξίες ή αρχεία. Η λίστα του site αντικαθίσταται από αυτή.",
      "cx.portalShop": "Κατάστημα", "cx.portalSend": "Αποστολή {n}", "cx.portalOk": "Στάλθηκαν στο site: {n} συμφωνητικά", "cx.portalSkip": "Στάλθηκαν: {n}, δεν έγιναν δεκτά: {s}", "cx.portalNone": "Πρόσθεσε πρώτα το κατάστημά σου στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.", "cx.portalOld": "{shop}: το Revenue Splitter του δεν δέχεται ακόμη συμφωνητικά (χρειάζεται 1.14.2 ή νεότερο).",
      "rc.none": "Κανένα συμφωνητικό για αυτό το site: σύνδεσε έναν συνεργάτη με δικαιούχο του Revenue Splitter στην καρτέλα του (Σύνοψη › Revenue Splitter) και δώσε στο συμφωνητικό ημέρα έναρξης.",
      "rc.n": "Συμφωνητικά για αυτό το site: {n}",
      "rc.left.nolink": "Δεν στέλνεται, ο συνεργάτης δεν είναι συνδεδεμένος με το Revenue Splitter: {t}",
      "rc.left.nofrom": "Δεν στέλνεται, δεν έχει ημέρα έναρξης: {t}",
      "rc.wkOn": "Το {shop} έχει κλειδί συμφωνητικών: κάθε αλλαγή στέλνεται μόνη της.",
      "rc.wkOff": "Το {shop} δεν έχει ακόμη κλειδί συμφωνητικών σε αυτή τη συσκευή. Φτιάξ' το στο WordPress (Noxpress › RS Συμφωνητικά) και πρόσθεσέ το στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες › Κλειδί συμφωνητικών.",
      "rc.sending": "Αποστολή…",
      "rc.done": "Στάλθηκαν στις {time}: το site αποθήκευσε {n}.",
      "rc.skipped": "Το site δεν δέχτηκε αυτά (έλεγξε το όνομα του δικαιούχου στην καρτέλα του συνεργάτη):",
      "rc.why.bad_id": "λάθος κωδικός",
      "rc.why.duplicate_id": "διπλός κωδικός",
      "rc.why.unknown_beneficiary": "δεν υπάρχει τέτοιος δικαιούχος στο Revenue Splitter",
      "rc.why.bad_title": "λάθος τίτλος",
      "rc.why.bad_fmt": "λάθος μορφή",
      "rc.why.bad_date": "λάθος ημέρα",
      "rc.why.bad_state": "λάθος κατάσταση",
      "rc.why.bad_renewed": "λάθος ημέρες ανανέωσης",
      "rc.why.bad_item": "δεν διαβάζεται",
      "rc.err.auth": "Το {shop} δεν δέχτηκε το κλειδί συμφωνητικών. Φτιάξε νέο στο WordPress (Noxpress › RS Συμφωνητικά) και άλλαξέ το στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "rc.err.rskey": "Το {shop} δεν έχει κλειδί συμφωνητικών σε αυτή τη συσκευή. Φτιάξ' το στο WordPress (Noxpress › RS Συμφωνητικά) και πρόσθεσέ το στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες › Κλειδί συμφωνητικών.",
      "rc.err.busy": "Το {shop} ζήτησε να περιμένουμε λίγο (πολλές προσπάθειες). Δοκίμασε ξανά σε λίγα λεπτά.",
      "rc.err.offline": "Είσαι εκτός σύνδεσης. Δοκίμασε ξανά όταν συνδεθείς.",
      "rc.err.keys": "Τα κλειδιά του {shop} δεν είναι σε αυτή τη συσκευή (Ρυθμίσεις › Συνδεδεμένες υπηρεσίες).",
      "rc.err.other": "Δεν βρέθηκε το {shop}. Δοκίμασε ξανά αργότερα.",
      "rc.err.big": "Η λίστα είναι πολύ μεγάλη για τον αναμεταδότη του orOS (περίπου 256 KB) και το {shop} δεν απάντησε απευθείας στο orOS. Για τόσο μεγάλες λίστες το site πρέπει να δέχεται το orOS απευθείας από τον browser (CORS για το useoros.online).",
      "rc.autoFail": "Τα συμφωνητικά δεν στάλθηκαν στο {shop}. Δες Λήξεις › Αποστολή στο site.",
      "rc.autoSkip": "Το {shop} δεν δέχτηκε {n} συμφωνητικά. Δες Λήξεις › Αποστολή στο site.",
      "rc.rqLeft": "Αιτήματα ανανέωσης για δικαιούχο που δεν είναι συνδεδεμένος με κανέναν συνεργάτη εδώ:",
      "rq.fup": "Αίτημα ανανέωσης: {t}",
      "rq.act": "Ζήτησε από το Author Portal να συζητήσουμε ανανέωση για «{t}».",
      "rq.untitled": "ένα συμφωνητικό",
      "rq.toast": "Αιτήματα ανανέωσης από το Author Portal: {n} (στην Ατζέντα)",
      "rq.noWrite": "Το {shop} δεν δέχτηκε το κλειδί συμφωνητικών, οπότε τα αιτήματα ανανέωσης δεν σημειώθηκαν ως διαβασμένα. Άλλαξε το κλειδί στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "pf.fupBio": "Αλλαγή σελίδας δημιουργού: {n}",
      "pf.fupCopies": "Αντίτυπα συγγραφέα: {q} × «{t}»",
      "pf.actBio": "Ζητήθηκε από το Author Portal νέο κείμενο για τη σελίδα:",
      "pf.actCopies": "Ζητήθηκαν από το Author Portal {q} αντίτυπα συγγραφέα του «{t}».",
      "pf.links": "Σύνδεσμοι:",
      "pf.photo": "Το αίτημα έχει και φωτογραφία.",
      "pf.photoFile": "Φωτογραφία {d}", "pf.photoAlt": "Η νέα φωτογραφία του δημιουργού", "pf.photoBig": "Η φωτογραφία είναι πολύ μεγάλη για τον αναμεταδότη του orOS και το site δεν απάντησε απευθείας. Άνοιξε το αίτημα στο site.", "pf.photoBad": "Η φωτογραφία δεν είναι εικόνα JPEG, PNG ή WebP, οπότε το orOS δεν την άνοιξε.", "pf.photoNone": "Η φωτογραφία δεν διαβάστηκε αυτή τη στιγμή.", "pf.photoSave": "Αποθήκευση στον φάκελο του συνεργάτη", "pf.photoSaved": "Αποθηκεύτηκε στον φάκελο του συνεργάτη.",
      "pf.note": "Σημείωση:",
      "pf.toast": "Αιτήματα δημιουργών από το Author Portal: {n} (στην Ατζέντα)",
      "pf.left": "Αιτήματα δημιουργών για δικαιούχο που δεν είναι συνδεδεμένος με κανέναν συνεργάτη εδώ:",
      "pf.noWrite": "Το {shop} δεν δέχτηκε το κλειδί συμφωνητικών, οπότε τα αιτήματα δημιουργών δεν σημειώθηκαν. Άλλαξε το κλειδί στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "pf.dlgT": "Απάντηση στον δημιουργό",
      "pf.dlgHint": "Ο δημιουργός τη διαβάζει στο Author Portal. Αν κλείσεις το παράθυρο, στέλνεται «Έγινε» με την απάντηση που βλέπεις.",
      "pf.result": "Αποτέλεσμα",
      "pf.done": "Έγινε",
      "pf.declined": "Απορρίφθηκε",
      "pf.reply": "Απάντηση (έως 500 χαρακτήρες)",
      "pf.later": "Αργότερα",
      "pf.send": "Αποστολή",
      "pf.defBio": "Η σελίδα σου ενημερώθηκε. Ευχαριστούμε!",
      "pf.defCopies": "Τα αντίτυπά σου ετοιμάζονται και έρχονται.",
      "dt.fup": "Έλεγξε τα στοιχεία που έστειλε {n} από το Author Portal",
      "dt.head": "Έστειλε νέα στοιχεία από το Author Portal (πρόταση μέχρι να την εφαρμόσεις):",
      "dt.cleared": "(διαγράφηκε)",
      "dt.pay": "Άλλαξαν τα στοιχεία πληρωμής.",
      "dt.toast": "Στοιχεία δημιουργών από το Author Portal: {n} (στην Ατζέντα)",
      "dt.left": "Αιτήματα στοιχείων για δικαιούχο που δεν είναι συνδεδεμένος με κανέναν συνεργάτη εδώ:",
      "dt.noWrite": "Το {shop} δεν δέχτηκε το κλειδί συμφωνητικών, οπότε τα αιτήματα στοιχείων δεν σημειώθηκαν. Άλλαξε το κλειδί στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "dt.view": "Έλεγχος στοιχείων",
      "dt.dlgT": "Στοιχεία από το Author Portal",
      "dt.loading": "Διαβάζω το αίτημα από το κατάστημα…",
      "dt.gone": "Το αίτημα δεν περιμένει πια στο κατάστημα (εφαρμόστηκε ή απορρίφθηκε εκεί) ή το κατάστημα δεν απαντά αυτή τη στιγμή.",
      "dt.colNow": "Τώρα στο orOS", "dt.colNew": "Νέο",
      "dt.to.ct": "Πάνε στις Επαφές (τα γενέθλια φαίνονται και στο Ημερολόγιο, μόνο στις συσκευές σου)",
      "dt.to.crm": "Πάνε στο CRM (οι κρυφές τιμές μένουν κρυμμένες στην καρτέλα)",
      "dt.to.nl": "Πάει στο Newsletter",
      "dt.show": "Εμφάνιση κρυφών τιμών", "dt.hide": "Απόκρυψη τιμών",
      "dt.empty": "—",
      "dt.nlList": "Λίστα Newsletter",
      "dt.nlPick": "Διάλεξε λίστα",
      "dt.reply": "Απάντηση στον δημιουργό (έως 500 χαρακτήρες)",
      "dt.defApply": "Ευχαριστούμε, τα στοιχεία σου ενημερώθηκαν.",
      "dt.hint": "Η Εφαρμογή γράφει τα νέα στοιχεία στο orOS και το κατάστημα τα κρατά μετά στο portal. Η Απόρριψη δεν αλλάζει τίποτα· ο δημιουργός διαβάζει την απάντησή σου.",
      "dt.apply": "Εφαρμογή", "dt.decline": "Απόρριψη", "dt.later": "Αργότερα",
      "dt.ansDone": "Τα στοιχεία από το Author Portal εφαρμόστηκαν.",
      "dt.ansDecl": "Τα στοιχεία από το Author Portal απορρίφθηκαν.",
      "dt.noShell": "Οι Επαφές και το Newsletter ενημερώνονται μόνο με το CRM ανοιχτό μέσα στο orOS· εδώ αλλάζει μόνο το CRM.",
      "dt.res.crm": "Το CRM ενημερώθηκε",
      "dt.res.ct.ok": "Οι Επαφές ενημερώθηκαν", "dt.res.ct.same": "Οι Επαφές τα είχαν ήδη", "dt.res.ct.noapp": "Οι Επαφές δεν ενημερώθηκαν: άνοιξε πρώτα μία φορά τις Επαφές σε αυτή τη συσκευή",
      "dt.res.ct.gone": "Οι Επαφές δεν ενημερώθηκαν: η συνδεδεμένη επαφή έχει διαγραφεί", "dt.res.ct.err": "Οι Επαφές δεν αποθηκεύτηκαν",
      "dt.res.nl.sub": "Newsletter: εγγράφηκε", "dt.res.nl.again": "Newsletter: ξανά στη λίστα", "dt.res.nl.unsub": "Newsletter: διαγράφηκε από τη λίστα",
      "dt.res.nl.same": "Newsletter: τίποτα για αλλαγή", "dt.res.nl.nolist": "Newsletter: δεν διάλεξες λίστα, δεν άλλαξε τίποτα",
      "dt.res.nl.noemail": "Newsletter: ο συνεργάτης δεν έχει e-mail, δεν άλλαξε τίποτα",
      "dt.res.nl.left": "Newsletter: η διεύθυνση είχε επιστροφές ή παράπονο, οπότε δεν προστέθηκε",
      "dt.res.nl.supp": "Newsletter: η διεύθυνση είχε διαγραφεί οριστικά, οπότε δεν προστέθηκε",
      "dt.res.nl.noapp": "Το Newsletter δεν ενημερώθηκε: άνοιξε πρώτα μία φορά το Newsletter σε αυτή τη συσκευή", "dt.res.nl.err": "Το Newsletter δεν αποθηκεύτηκε",
      "dt.cdSec": "Στοιχεία από το Author Portal",
      "dt.grp.who": "Πρόσωπο", "dt.grp.addr": "Διεύθυνση", "dt.grp.phone": "Τηλέφωνα", "dt.grp.tax": "Φορολογικά", "dt.grp.pay": "Πληρωμή",
      "dt.grp.reg": "Μητρώα", "dt.grp.social": "Κοινωνικά δίκτυα και ιστότοπος", "dt.grp.nl": "Newsletter",
      "dt.pm.iban": "Τραπεζική μεταφορά (IBAN)", "dt.pm.iris": "IRIS", "dt.pm.other": "Άλλο",
      "dt.nl.yes": "Ναι", "dt.nl.no": "Όχι",
      "dtf.birth_date": "Ημερομηνία γέννησης", "dtf.first_name": "Όνομα", "dtf.last_name": "Επώνυμο", "dtf.father_name": "Πατρώνυμο",
      "dtf.street": "Οδός και αριθμός", "dtf.city": "Πόλη", "dtf.area": "Περιοχή", "dtf.postcode": "Ταχυδρομικός κώδικας",
      "dtf.phone_land": "Σταθερό", "dtf.phone_mobile": "Κινητό", "dtf.viber": "Viber", "dtf.occupation": "Επάγγελμα",
      "dtf.afm": "ΑΦΜ", "dtf.doy": "ΔΟΥ", "dtf.pay_method": "Τρόπος πληρωμής", "dtf.iban": "IBAN",
      "dtf.bank": "Τράπεζα", "dtf.iban_holder": "Δικαιούχος λογαριασμού", "dtf.iris": "IRIS", "dtf.pay_note": "Σημείωση πληρωμής",
      "dtf.reg_nlg": "Εθνική Βιβλιοθήκη", "dtf.reg_biblionet": "Biblionet", "dtf.reg_osdel": "ΟΣΔΕΛ", "dtf.reg_goodreads": "Goodreads",
      "dtf.facebook": "Facebook", "dtf.instagram": "Instagram", "dtf.tiktok": "TikTok", "dtf.youtube": "YouTube", "dtf.spotify": "Spotify",
      "dtf.other_social": "Άλλο κοινωνικό δίκτυο", "dtf.website": "Ιστότοπος", "dtf.newsletter": "Newsletter",
      "dt.preT": "Συμπλήρωση των φορμών του portal από το orOS",
      "dt.preHint": "Στέλνει ό,τι ξέρει το orOS για κάθε συνδεδεμένο δημιουργό (όνομα, διεύθυνση, τηλέφωνα, φορολογικά και στοιχεία πληρωμής, μητρώα, συνδέσμους), ώστε η φόρμα του στο Author Portal να ξεκινά συμπληρωμένη. Έλεγξε πρώτα: τότε δεν αποθηκεύεται τίποτα.",
      "dt.preOver": "Αντικατάσταση και όσων έχουν ήδη συμπληρώσει οι δημιουργοί",
      "dt.preCheck": "Έλεγχος (δεν αποθηκεύεται τίποτα)",
      "dt.preSend": "Συμπλήρωση φορμών",
      "dt.preN": "Δημιουργοί με στοιχεία για αποστολή: {n}",
      "dt.preNone": "Κανένας συνδεδεμένος δημιουργός δεν έχει ακόμη στοιχεία στο orOS.",
      "dt.preAsk": "Αποστολή των στοιχείων {n} δημιουργών στο {shop}; Θα τα δουν στο Author Portal.",
      "dt.preDone": "Το {shop} αποθήκευσε τα στοιχεία: {r}",
      "dt.preDry": "Το {shop} θα αποθήκευε: {r}",
      "dt.preErr": "Το {shop} δεν δέχτηκε τα στοιχεία.",
      "dt.preOld": "Το {shop} δεν έχει ακόμη φόρμες στοιχείων (Revenue Splitter πριν το 1.31).",
      "dt.preRes": "{ok} από {n} δημιουργούς, νέα πεδία: {set}, πεδία που είχαν ήδη συμπληρώσει οι δημιουργοί: {skip}",
      "dt.preBad": "Δεν πέρασαν, επειδή μια τιμή απορρίφθηκε (δεν ορίστηκε τίποτα γι' αυτούς): {names}",
      "dt.preUnk": "Ονόματα που δεν γνωρίζει το portal: {names}",
      "dt.preKey": "Αποθηκευμένα στοιχεία που το portal δεν μπορεί να διαβάσει με το τρέχον κλειδί: {names}",
      "dt.preHave": "Το portal έχει ήδη στοιχεία για {have} από τους {n} δημιουργούς.",
      "pf.ansDone": "Απάντηση στο Author Portal (έγινε):",
      "pf.ansDecl": "Απάντηση στο Author Portal (απορρίφθηκε):",
      "pf.view": "Δες το αίτημα",
      "pf.viewT": "Αίτημα από το Author Portal",
      "pf.loading": "Διαβάζω το αίτημα από το κατάστημα…",
      "pf.gone": "Το αίτημα δεν διαβάστηκε από το κατάστημα (χωρίς σύνδεση, χωρίς κλειδί συμφωνητικών ή Revenue Splitter πριν το 1.18).",
      "pf.new": "Νέο κείμενο",
      "pf.was": "Κείμενο της σελίδας τώρα",
      "pf.copy": "Αντιγραφή",
      "pf.copied": "Αντιγράφηκε",
      "pf.closed.done": "Έκλεισε ως «έγινε»",
      "pf.closed.declined": "Έκλεισε ως «απορρίφθηκε»",
      "pf.bioFile": "Αίτημα κειμένου σελίδας {d}.txt",
      "pd.open": "Στάδιο παραγωγής…",
      "pd.title": "Στάδιο παραγωγής στο Author Portal",
      "pd.hint": "Το Revenue Splitter (1.18.0 ή νεότερο) δείχνει σε κάθε δημιουργό σε ποιο στάδιο είναι το έργο του. Στέλνονται μόνο οι κάρτες που τσεκάρεις, με τη φάση τους, την ημερομηνία κυκλοφορίας από το Publishing και το κείμενο μετά τη γραμμή «Για τον δημιουργό:» στην περιγραφή της κάρτας. Τίποτε άλλο από την κάρτα.",
      "pd.board": "Πίνακας Kanban",
      "pd.off": "Ανενεργό",
      "pd.offHint": "Διάλεξε τον πίνακα του οποίου οι στήλες είναι τα στάδια παραγωγής.",
      "pd.noBoard": "Αυτός ο πίνακας δεν υπάρχει σε αυτή τη συσκευή (μετονομάστηκε ή αρχειοθετήθηκε;).",
      "pd.n": "{n} γραμμές πηγαίνουν στο site ({c} κάρτες τσεκαρισμένες).",
      "pd.phase": "Φάση {n}",
      "pd.noPhase": "χωρίς φάση ακόμα",
      "pd.inherit": "Όπως η προηγούμενη στήλη",
      "pd.map": "Στήλες και φάσεις",
      "pd.ph1": "Αξιολόγηση και συμφωνία",
      "pd.ph2": "Επιμέλεια",
      "pd.ph3": "Εικονογράφηση και εξώφυλλο",
      "pd.ph4": "Σελιδοποίηση",
      "pd.ph5": "Διορθώσεις και τελικός έλεγχος",
      "pd.ph6": "Παραγωγή και τύπωμα",
      "pd.ph7": "Κυκλοφορία",
      "pd.left": "Τσεκαρισμένες κάρτες που δεν στέλνονται:",
      "pd.why.noben": "δεν έχει συνδεδεμένο δημιουργό (σύνδεσε την κάρτα στα «Κάρτες, σημειώσεις και αρχεία» του συνεργάτη ή τον συγγραφέα του τίτλου στο Publishing, και τον συνεργάτη με το Revenue Splitter)",
      "pd.why.badid": "το id της κάρτας δεν μπορεί να σταλεί",
      "pd.why.notitle": "η κάρτα δεν έχει τίτλο",
      "pd.why.old": "κυκλοφόρησε πριν από πάνω από 30 ημέρες",
      "pd.why.max": "πάνω από 500 γραμμές",
      "pd.send": "Αποστολή τώρα ({n})",
      "pd.done": "Το site αποθήκευσε {n} γραμμές στις {time}.",
      "pd.old": "Το {shop} δεν δέχεται ακόμα το στάδιο παραγωγής: χρειάζεται Revenue Splitter 1.18.0 ή νεότερο.",
      "pd.old2": "Το {shop} δεν δέχεται ακόμα τα δικά σου βήματα: χρειάζεται Revenue Splitter 1.21.0 ή νεότερο.",
      "pd.why.done": "σε τερματισμό: η μπάρα του δημιουργού κρύβεται μέχρι το επόμενο βήμα",
      "pd.why.nostep": "δεν υπάρχει βήμα πριν από τη στήλη της (σημείωσε τη στήλη ή μια πριν από αυτήν ως βήμα στο Kanban › ρυθμίσεις στήλης)",
      "pd.v2": "Ισχύουν τα δικά σου βήματα: οι στήλες του Kanban που σημείωσες ως βήματα (ρυθμίσεις στήλης › Author Portal) είναι τα στάδια που βλέπει ο δημιουργός, με τη σειρά τους και την επεξήγησή σου. Τσέκαρε μια κάρτα στο Kanban (κάρτα › Author Portal) για να τη δει ο δημιουργός της.",
      "pd.v2steps": "{board}: {n} βήματα",
      "pd.v2card": "{card} · βήμα {i} από {n}: {step}",
      "pd.autoSkip": "Το {shop} παρέλειψε {n} γραμμές παραγωγής (CRM › Λήξεις › Στάδιο παραγωγής…).",
      "pd.autoFail": "Το στάδιο παραγωγής δεν στάλθηκε στο {shop}.",
      "cx.set": "Συμφωνητικά", "cx.lbl": "Ετικέτα Ημερολογίου για τις λήξεις", "cx.lbl.own": "CRM (δική του ετικέτα)", "cx.kb": "Πίνακας Kanban για κάρτες συμφωνητικών", "cx.kbPh": "Ο πίνακας που είναι ανοιχτός",
      "toast.ctrDel": "Το συμφωνητικό διαγράφηκε", "toast.noDisk": "Ο δίσκος του orOS δεν είναι διαθέσιμος εδώ.", "toast.fileSaved": "Αποθηκεύτηκε στα Αρχεία: {p}", "toast.fileBig": "Έως 20 MB ανά αρχείο.",
      "act.inv": "Τιμολόγιο", "act.quote": "Προσφορά",
      "docs.inv": "Τιμολόγια", "docs.quote": "Προσφορές", "docs.allInv": "Όλα στην Τιμολόγηση",
      "docs.invNone": "Δεν υπάρχουν τιμολόγια ακόμη. Όσα εκδίδεις με το κουμπί Τιμολόγιο εμφανίζονται εδώ.",
      "docs.quoteNone": "Δεν υπάρχουν προσφορές ακόμη. Εδώ εμφανίζονται οι προσφορές σε πελάτη με αυτό το όνομα ή ΑΦΜ.",
      "docs.tot": "Τιμολογήθηκαν {i} · εισπράχθηκαν {p}", "docs.open": "ανεξόφλητα {v}", "docs.overdue": "ληξιπρόθεσμα {v}",
      "ik.inv": "Τιμολόγιο", "ik.rcpt": "Απόδειξη", "ik.pro": "Προτιμολόγιο", "ik.cred": "Πιστωτικό", "ik.ext": "Καταχωρισμένο τιμολόγιο",
      "is.void": "Ακυρωμένο", "is.pro": "Προτιμολόγιο", "is.credit": "Πιστωτικό", "is.paid": "Εξοφλημένο",
      "is.partial": "Μερικώς εξοφλημένο", "is.overdue": "Ληξιπρόθεσμο", "is.unpaid": "Ανεξόφλητο",
      "qs.draft": "Πρόχειρη", "qs.sent": "Απεστάλη", "qs.accepted": "Αποδεκτή", "qs.rejected": "Απορρίφθηκε", "qs.expired": "Έληξε",
      "deal.inv": "Τιμολόγηση της ευκαιρίας", "deal.quote": "Προσφορά για την ευκαιρία",
      "toast.noInv": "Η εφαρμογή Τιμολόγηση δεν είναι διαθέσιμη.", "toast.noQuote": "Οι Προσφορές της Τιμολόγησης δεν είναι διαθέσιμες.",
      "toast.quoteCur": "Οι Προσφορές δουλεύουν σε EUR ή USD. Άλλαξε το νόμισμα στις ρυθμίσεις του CRM ή φτιάξε την προσφορά στις Προσφορές.",
      "set.import": "Εισαγωγή πελατών (CSV)",
      "en.all": "Ενημέρωση πελατών από online πηγές", "en.one": "Ενημέρωση online",
      "en.empty": "Κανένας πελάτης δεν έχει email, τηλέφωνο ή ιστοσελίδα για αναζήτηση.",
      "en.done": "Ενημερώθηκαν {n} πελάτες", "en.link": "Σύνδεσμος",
      "imp.title": "Εισαγωγή πελατών", "imp.new": "Νέοι πελάτες: {n}", "imp.dup": "Υπάρχουν ήδη (παραλείπονται): {n}",
      "imp.noName": "Γραμμές χωρίς όνομα (παραλείπονται): {n}", "imp.over": "Πάνω από το όριο των {max} πελατών (παραλείπονται): {n}",
      "imp.tags": "Νέες ετικέτες: {n}", "imp.more": "και άλλοι {n}", "imp.go": "Εισαγωγή {n}", "imp.none": "Δεν υπάρχει κάτι νέο για εισαγωγή.",
      "imp.bad": "Δεν βρέθηκε στήλη ονόματος. Η πρώτη γραμμή πρέπει να έχει ονόματα στηλών, όπως Επωνυμία, Όνομα ή Name.",
      "imp.done": "Εισήχθησαν {n} πελάτες",
      "mail.subj": "Θέμα: {s}", "mail.noCust": "Κανένας πελάτης δεν έχει το {email}. Πρόσθεσέ τον και μετά κατέγραψε το email.",
      "tl.g.all": "Όλα", "tl.g.crm": "Επαφές", "tl.g.money": "Χρήματα", "tl.g.stock": "Απόθεμα", "tl.g.work": "Εργασία", "tl.g.pub": "Εκδόσεις",
      "tl.won": "Κερδισμένη ευκαιρία", "tl.lost": "Χαμένη ευκαιρία", "tl.inv": "Έκδοση τιμολογίου", "tl.cred": "Πιστωτικό", "tl.pay": "Είσπραξη",
      "tl.bill": "Λαμβανόμενο τιμολόγιο", "tl.bpay": "Πλήρωσες", "tl.po": "Παραγγελία", "tl.recv": "Παραλαβή", "tl.ship": "Παράδοση στο κατάστημα",
      "tl.settle": "Εκκαθάριση", "tl.back": "Επιστροφή από το κατάστημα", "tl.work": "Εργασία", "tl.stmt": "Εκκαθάριση δικαιωμάτων", "tl.roy": "Πληρωμή δικαιωμάτων",
      "tl.bin": "Έσοδο", "tl.bout": "Έξοδο", "tl.pcs": "{q} τεμ.", "tl.more": "Περισσότερα ({n})",
      "tl.app.crm": "Πελάτες", "tl.app.invoices": "Τιμολόγια", "tl.app.stock": "Απόθεμα", "tl.app.timesheet": "Ώρες εργασίας", "tl.app.publish": "Εκδόσεις", "tl.app.budget": "Έσοδα & Έξοδα",
      "hist.none": "Τίποτα καταγεγραμμένο ακόμη.", "deals.none": "Καμία ευκαιρία ακόμη.", "fups.none": "Κανένα follow-up.",
      "fups.done": "Ολοκληρωμένα", "hist.add": "+ Καταγραφή", "deals.add": "+ Ευκαιρία", "fups.add": "+ Follow-up",
      "stage.new": "Νέα", "stage.contact": "Επικοινωνία", "stage.proposal": "Πρόταση", "stage.nego": "Διαπραγμάτευση",
      "stage.won": "Κερδήθηκε", "stage.lost": "Χάθηκε",
      "pipe.open": "Ανοιχτές ευκαιρίες: {n}", "pipe.val": "Αξία {v}", "pipe.w": "Σταθμισμένη {v}", "pipe.wonM": "Κερδισμένα του μήνα {v}",
      "pipe.empty": "Καμία ευκαιρία ακόμη. Ευκαιρία είναι κάτι που ελπίζεις να πουλήσεις: ένα έργο, μια παραγγελία, ένα συμβόλαιο.",
      "pipe.move": "Μετακίνηση σε στάδιο", "pipe.older": "{n} παλαιότερες",
      "pipe.prob": "πιθανότητα {p}%",
      "ag.late": "Καθυστερούν", "ag.today": "Σήμερα", "ag.soon": "Επόμενες 7 μέρες",
      "ag.empty": "Τίποτα για follow-up. Πρόσθεσε ένα από τη σελίδα ενός πελάτη ή με το Νέο.",
      "ag.done": "Έγινε", "ag.snooze1": "Αύριο", "ag.snooze7": "Σε μία εβδομάδα", "ag.edit": "Επεξεργασία", "ag.todo": "Στείλε στο To-Do",
      "ag.delete": "Διαγραφή",
      "due.today": "σήμερα", "due.tomorrow": "αύριο", "due.yday": "χθες", "due.in": "σε {n} μέρες", "due.late": "καθυστερεί {n} μέρες",
      "d.open": "Ανοιχτό pipeline", "d.openSub": "Ευκαιρίες: {n} · σταθμισμένη {w}", "d.wonM": "Κερδισμένα του μήνα", "d.wonY": "Κερδισμένα του έτους",
      "d.rate": "Ποσοστό επιτυχίας", "d.rateSub": "φέτος", "d.rateNone": "–", "d.late": "Follow-ups σε καθυστέρηση", "d.today": "Για σήμερα",
      "d.forgot": "Χωρίς επαφή", "d.forgotSub": "{n}+ μέρες", "d.leads": "Νέοι υποψήφιοι", "d.leadsSub": "αυτόν τον μήνα",
      "d.ctrOn": "Συμφωνητικά σε ισχύ", "d.ctrOnSub": "από {n}", "d.ctrNeeds": "Θέλουν απόφαση", "d.ctrNeedsSub": "{e} έληξαν · {s} λήγουν σύντομα", "d.ctrNext": "Επόμενη λήξη", "d.ctrNone": "καμία μπροστά", "d.ctrList": "Συμφωνητικά που θέλουν απόφαση", "d.ctrAll": "Όλα τα συμφωνητικά",
      "d.byStage": "Ανοιχτές ευκαιρίες ανά στάδιο", "d.byStatus": "Πελάτες", "d.forgotList": "Ώρα να τους μιλήσεις",
      "d.none": "Πρόσθεσε πελάτες και ευκαιρίες για να δεις αριθμούς εδώ.",
      "d.unpaid": "Ανεξόφλητα τιμολόγια", "d.unpaidSub": "ληξιπρόθεσμα {v}", "d.unpaidNone": "τίποτα ληξιπρόθεσμο",
      "ed.save": "Αποθήκευση", "ed.cancel": "Άκυρο", "ed.delete": "Διαγραφή", "ed.close": "Κλείσιμο",
      "ed.custNew": "Νέος πελάτης", "ed.custEdit": "Επεξεργασία πελάτη", "ed.kind": "Είδος", "ed.name": "Επωνυμία",
      "ed.namePh.co": "Επωνυμία εταιρείας", "ed.namePh.person": "Ονοματεπώνυμο", "ed.alias": "Διακριτικός τίτλος", "ed.status": "Κατάσταση",
      "ed.star": "Με αστέρι", "ed.tags": "Ετικέτες", "ed.tagsManage": "Διαχείριση ετικετών", "ed.afm": "ΑΦΜ", "ed.doy": "ΔΟΥ",
      "ed.job": "Επάγγελμα", "ed.addr": "Διεύθυνση", "ed.country": "Χώρα", "ed.phone": "Τηλέφωνο", "ed.email": "Email",
      "ed.web": "Ιστότοπος", "ed.src": "Πηγή", "ed.srcPh": "Σύσταση, site, έκθεση…", "ed.notes": "Σημειώσεις",
      "ed.billing": "Στοιχεία τιμολόγησης", "ed.contact": "Στοιχεία επικοινωνίας",
      "ed.dupAfm": "Υπάρχει ήδη πελάτης με αυτό το ΑΦΜ: {name}.", "ed.dupName": "Υπάρχει ήδη πελάτης με αυτό το όνομα.",
      "ed.nameReq": "Γράψε πρώτα ένα όνομα.", "ed.asNewWho": "Υπεύθυνος επικοινωνίας: {name}",
      "ed.personNew": "Προσθήκη ανθρώπου", "ed.personEdit": "Άνθρωπος", "ed.fromContacts": "Από τις Επαφές", "ed.byName": "Ή με όνομα",
      "ed.role": "Ρόλος", "ed.rolePh": "Λογιστήριο, αποφασίζει, …", "ed.toContacts": "Προσθήκη στις Επαφές",
      "ed.toContactsHint": "Ανοίγει τις Επαφές με τα στοιχεία συμπληρωμένα· αποθηκεύεται εκεί μόνο όταν πατήσεις Αποθήκευση.",
      "ed.pickContact": "Διάλεξε επαφή", "ed.searchContacts": "Αναζήτηση επαφών…", "ed.noContacts": "Δεν βρέθηκαν επαφές.",
      "ed.linked": "Συνδεδεμένος με τις Επαφές: {name}", "ed.unlink": "Αποσύνδεση",
      "ed.dealNew": "Νέα ευκαιρία", "ed.dealEdit": "Ευκαιρία", "ed.cust": "Πελάτης", "ed.title": "Τίτλος", "ed.titlePh": "Νέο site, 50 καρέκλες…",
      "ed.value": "Αξία ({c})", "ed.stage": "Στάδιο", "ed.prob": "Πιθανότητα (%)", "ed.probPh": "{p} (του σταδίου)",
      "ed.closeDay": "Αναμενόμενο κλείσιμο", "ed.why": "Γιατί χάθηκε", "ed.titleReq": "Δώσε έναν τίτλο στην ευκαιρία.",
      "ed.valBad": "Αυτό το ποσό δεν είναι αριθμός.",
      "ed.logNew": "Καταγραφή επικοινωνίας", "ed.logEdit": "Επικοινωνία", "ed.when": "Πότε", "ed.date": "Ημερομηνία", "ed.time": "Ώρα",
      "ed.who": "Με", "ed.whoNone": "—", "ed.deal": "Ευκαιρία", "ed.dealNone": "Καμία ευκαιρία", "ed.text": "Τι ειπώθηκε",
      "ed.next": "Επόμενο follow-up", "ed.nextNone": "Κανένα", "ed.next3": "Σε 3 μέρες", "ed.next7": "Σε μία εβδομάδα", "ed.next14": "Σε 2 εβδομάδες",
      "ed.nextText": "Follow-up",
      "ed.fupNew": "Νέο follow-up", "ed.fupEdit": "Follow-up", "ed.fupText": "Τι να κάνεις", "ed.fupPh": "Τηλεφώνησε για την προσφορά…",
      "ed.fupDone": "Έγινε", "ed.textReq": "Γράψε τι να κάνεις.", "ed.timeOpt": "Ώρα (προαιρετικά)",
      "ed.needCust": "Πρόσθεσε πρώτα έναν πελάτη.",
      "set.title": "Ρυθμίσεις", "set.cur": "Νόμισμα", "set.forget": "«Χωρίς επαφή» μετά από", "set.days": "{n} μέρες",
      "set.stages": "Στάδια pipeline",
      "stg.title": "Στάδια pipeline", "stg.hint": "Μετονόμασε, άλλαξε σειρά, πρόσθεσε δικά σου ή κρύψε όσα δεν χρησιμοποιείς. Ο αριθμός είναι η προεπιλεγμένη πιθανότητα. Τα Κερδήθηκε και Χάθηκε μένουν ως έχουν.",
      "stg.name": "Όνομα σταδίου", "stg.prob": "Προεπιλεγμένη πιθανότητα (%)", "stg.up": "Πάνω", "stg.down": "Κάτω",
      "stg.hide": "Απόκρυψη", "stg.del": "Διαγραφή", "stg.show": "Εμφάνιση: {name}", "stg.hiddenHead": "Κρυμμένα",
      "stg.newPh": "Νέο στάδιο", "stg.add": "Προσθήκη", "stg.max": "Έως {n} ανοιχτά στάδια.",
      "stg.notEmpty": "Το {name} έχει ακόμα ευκαιρίες ({n}). Μετακίνησέ τες πρώτα σε άλλο στάδιο.", "stg.last": "Χρειάζεται ένα ανοιχτό στάδιο.",
      "stg.hidden": "Κρύφτηκε: {name}", "stg.deleted": "Διαγράφηκε: {name}",
      "set.tags": "Ετικέτες", "set.export": "Εξαγωγή πελατών (CSV)", "set.sheet": "Άνοιγμα στο Υπολογιστικό φύλλο",
      "set.sheetCap": "Χωρούν μόνο οι πρώτοι {n} πελάτες σε ένα φύλλο", "set.backup": "Αντίγραφο (JSON)", "set.restore": "Επαναφορά αντιγράφου",
      "set.osave": "Αρχείο orOS (.oroscrm)", "set.oopen": "Άνοιγμα αρχείου orOS…", "set.ofolder": "Αποσυμπιεσμένος φάκελος orOS…",
      "set.restoreHint": "Το αντίγραφο συγχωνεύεται με ό,τι έχεις: τίποτα δεν σβήνεται και κανένα παλιότερο αντίγραφο δεν γράφει πάνω σε νεότερο.",
      "set.usage": "Η εφαρμογή χρησιμοποιεί {kb} KB από τον χώρο του browser που μοιράζονται όλες οι εφαρμογές του orOS.",
      "tags.title": "Ετικέτες", "tags.new": "Νέα ετικέτα", "tags.none": "Καμία ετικέτα ακόμη.", "tags.namePh": "Όνομα ετικέτας",
      "tags.add": "Προσθήκη", "tags.del": "Διαγραφή της ετικέτας «{name}»; Θα φύγει από όλους τους πελάτες.",
      "toast.saved": "Αποθηκεύτηκε", "toast.deleted": "Διαγράφηκε", "toast.custDel": "Διαγράφηκε: {name}", "toast.undo": "Αναίρεση",
      "toast.done": "Έγινε: {text}", "toast.logIt": "Καταγραφή", "toast.moved": "Στο στάδιο {stage}",
      "toast.snoozed": "Μετακινήθηκε: {d}", "toast.logged": "Καταγράφηκε", "toast.full": "Ο χώρος του browser γέμισε: αυτή η αλλαγή ΔΕΝ αποθηκεύτηκε.",
      "toast.restored": "Το αντίγραφο συγχωνεύτηκε", "toast.badFile": "Αυτό δεν είναι αντίγραφο του CRM.", "toast.exported": "Αποθηκεύτηκε: {name}",
      "toast.todo": "Στάλθηκε στο To-Do", "toast.gone": "Αυτό έχει διαγραφεί.",
      "confirm.cust": "Διαγραφή του πελάτη {name}; Φεύγουν μαζί οι ευκαιρίες, το ιστορικό και τα follow-ups του.",
      "aria.star": "Αστέρι", "aria.edit": "Επεξεργασία", "aria.more": "Περισσότερα", "aria.remove": "Αφαίρεση",
      "unknown": "Άγνωστος πελάτης",
      "toast.already": "Αυτό το follow-up έχει ήδη γίνει."
    }
  };
  // a pack language: STRINGS[LANG] = English + the "crm" pack
  if (window.orosI18n) window.orosI18n.table(STRINGS, "crm", LANG);

  function t(key, vars) {
    var s = (STRINGS[LANG] || STRINGS.en)[key];
    if (s === undefined) s = STRINGS.en[key];
    if (s === undefined) return key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(String(vars[k])); });
    return s;
  }

  var UI = {
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>',
    starOn: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    call: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/></svg>',
    meet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
    msg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>',
    log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M3 4h18M3 9h18M3 14h9"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
    deal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
    pipe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="12" rx="1"/><rect x="17" y="3" width="4" height="7" rx="1"/></svg>',
    agenda: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 15l2 2 4-4"/></svg>',
    dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-6"/></svg>',
    todo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    contact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'
  };
  var KIND_ICON = { call: "call", mail: "mail", meet: "meet", msg: "msg", note: "note" };
  var TAB_ICON = { cust: "users", pipe: "pipe", agenda: "agenda", ctr: "doc", dash: "dash" };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function iconBtn(name, label, fn, cls) {
    var b = el("button", "icon-btn " + (cls || ""));
    b.type = "button";
    b.innerHTML = UI[name];          // constant SVG
    b.setAttribute("aria-label", label);
    b.title = label;
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function txtBtn(name, label, fn, cls) {
    var b = el("button", "txt-btn " + (cls || ""));
    b.type = "button";
    if (name) b.innerHTML = UI[name];   // constant SVG
    b.appendChild(el("span", "", label));
    if (fn) b.addEventListener("click", fn);
    return b;
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function todayYmd() { return C.ymdOf(Date.now()); }
  function ymdDate(ymd) { var p = ymd.split("-"); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
  function fmtDate(ymd) {
    var d = ymdDate(ymd), sameYear = ymd.slice(0, 4) === todayYmd().slice(0, 4);
    return d.toLocaleDateString(LOCALE, sameYear ? { day: "numeric", month: "short", weekday: "short" }
                                                  : { day: "numeric", month: "short", year: "numeric" });
  }
  function fmtMs(ms) {
    var d = new Date(ms), ymd = C.ymdOf(ms);
    return fmtDate(ymd) + " · " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function relDay(ymd) {
    var n = C.dayDiff(todayYmd(), ymd);
    if (n === 0) return t("due.today");
    if (n === 1) return t("due.tomorrow");
    if (n === -1) return t("due.yday");
    if (n > 1 && n <= 7) return t("due.in", { n: n });
    if (n < -1) return t("due.late", { n: -n });
    return fmtDate(ymd);
  }
  function lastLine(ms) {
    if (!ms) return t("last.never");
    var n = C.dayDiff(C.ymdOf(ms), todayYmd());
    if (n <= 0) return t("last.today");
    if (n === 1) return t("last.yday");
    if (n < 60) return t("last.days", { n: n });
    return t("last.date", { d: fmtDate(C.ymdOf(ms)) });
  }
  function money(cents) { return C.moneyStr(cents, data.prefs.cur, LANG); }
  function initials(name) {
    var w = String(name || "").trim().split(/\s+/).filter(Boolean);
    var s = (w[0] ? w[0].charAt(0) : "") + (w.length > 1 ? w[w.length - 1].charAt(0) : "");
    return (s || "?").toUpperCase();
  }
  function tagOf(id) { return C.byId(data.tags, id); }
  function hasRoles(c) { var p = C.ptOf(data, c.id); return !!(p && p.roles); }
  function rolesText(c) { return C.rolesOf(data, c).map(function (r) { return t("role." + r); }).join(", "); }
  function custColor(c) {
    var tg = c && c.tags && c.tags.length ? tagOf(c.tags[0]) : null;
    return tg ? COLORS[tg.col] : "";
  }
  // A stage's label: the user's name, else the built-in one. An id
  // that is gone (deleted on another device) reads as the stage the
  // deal now shows in (C.stageOf).
  function stageObj(id) { return C.stageOf(data, { stage: id }); }
  function stageName(id) {
    var s = stageObj(id);
    return s.name || t("stage." + s.id);
  }
  function safeUrl(u) {
    var s = String(u || "").trim();
    if (!s) return "";
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
    return /^https?:\/\//i.test(s) ? s : "";
  }
  function telHref(p) { return "tel:" + String(p || "").replace(/[^\d+*#]/g, ""); }

  // ---------- 2. Storage + prefs ----------
  var data = C.empty();
  var prefs = { tab: "cust", sel: "", filter: "all", tag: "", role: "", sort: "name", sub: "ov", stage: "new", cf: "needs" };

  // `saved` = the JSON of the data as last stored or adopted (a copy:
  // the mutations change `data` in place): commit() compares against
  // it to stamp CRM's own edits of synced contact fields.
  var saved = "";
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (!raw) { data = C.empty(); saved = ""; return; }
    try { data = C.norm(JSON.parse(raw)); }
    catch (e) {
      // keep the unreadable copy, start clean (never silently overwrite)
      try { localStorage.setItem(STORAGE_KEY + "-broken", raw); } catch (e2) {}
      data = C.empty();
    }
    saved = JSON.stringify(data);
  }
  function loadPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (p && typeof p === "object") {
        if (TABS.indexOf(p.tab) >= 0) prefs.tab = p.tab;
        if (CTR_FILTERS.indexOf(p.cf) >= 0 || p.cf === "rights") prefs.cf = p.cf;
        if (typeof p.sel === "string") prefs.sel = p.sel;
        if (["all", "lead", "active", "past", "star", "forgot"].indexOf(p.filter) >= 0) prefs.filter = p.filter;
        if (typeof p.tag === "string") prefs.tag = p.tag;
        if (C.ROLES.indexOf(p.role) >= 0) prefs.role = p.role;
        if (["name", "last", "next", "value"].indexOf(p.sort) >= 0) prefs.sort = p.sort;
        if (["ov", "hist", "deals", "fups", "docs"].indexOf(p.sub) >= 0) prefs.sub = p.sub;
        if (typeof p.stage === "string") prefs.stage = p.stage;
      }
    } catch (e) {}
  }
  var prefsTimer = null;
  function savePrefs() { clearTimeout(prefsTimer); prefsTimer = setTimeout(savePrefsNow, 300); }
  function savePrefsNow() {
    clearTimeout(prefsTimer);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  // Every write goes through here: canonical form (R26), quota
  // failures are surfaced (R30), the slice is marked dirty.
  function commit() {
    var next = C.norm(data);
    // CT-CRM: a synced field changed here takes this edit's stamp, so
    // it reaches the linked contact (and wins over an older change there)
    if (CS && next.cs && saved) next = CS.stampEdits(C, JSON.parse(saved), next);
    var json = JSON.stringify(next);
    try {
      localStorage.setItem(STORAGE_KEY, json);
    } catch (e) {
      load();                     // back to what is really stored
      showToast(t("toast.full"));
      render();
      return false;
    }
    data = next;
    saved = json;
    if (window.__orosSyncApi) window.__orosSyncApi.dirty();
    render();
    ctrChanged();                // RS-CTR: a shop with a write key gets the new list
    return true;
  }

  // R27: m moves only at a real change, strictly after the previous one.
  var lastStamp = 0;
  function stamp(prev) {
    var n = Date.now();
    if (n <= lastStamp) n = lastStamp + 1;
    if (prev && prev.m >= n) n = prev.m + 1;
    lastStamp = n;
    return n;
  }

  // ---------- 3. Mutations ----------
  function upsert(key, row) {
    var list = data[key], prev = C.byId(list, row.id);
    var next = Object.assign({}, row);
    next.m = stamp(prev);
    if (data.tombs[next.id] && data.tombs[next.id] >= next.m) next.m = data.tombs[next.id] + 1;
    if (prev) list[list.indexOf(prev)] = next; else list.push(next);
    return commit() ? next : null;
  }
  function tomb(id) {
    var n = stamp(null);
    data.tombs[id] = n;
    return n;
  }
  // Delete with Undo: Undo writes the rows back with fresh stamps
  // (a newer edit resurrects, R17).
  function removeRow(key, id, label) {
    var row = C.byId(data[key], id);
    if (!row) return;
    tomb(id);
    if (!commit()) return;
    undoToast(label || t("toast.deleted"), function () {
      delete data.tombs[id];
      upsert(key, row);
    });
  }
  function removeCustomer(c) {
    var kids = {
      deals: data.deals.filter(function (d) { return d.cust === c.id; }),
      acts: data.acts.filter(function (a) { return a.cust === c.id; }),
      fups: data.fups.filter(function (f) { return f.cust === c.id; }),
      ctr: (data.ctr || []).filter(function (k) { return k.cust === c.id; })
    };
    var pt = C.ptOf(data, c.id), rsl = C.byId(data.rsl, c.id);
    tomb(c.id);
    if (prefs.sel === c.id) { prefs.sel = ""; savePrefs(); }
    if (!commit()) return;
    undoToast(t("toast.custDel", { name: c.name }), function () {
      delete data.tombs[c.id];
      var back = Object.assign({}, c, { m: stamp(c) });
      data.cust.push(back);
      if (kids.ctr.length && !data.ctr) data.ctr = [];
      ["deals", "acts", "fups", "ctr"].forEach(function (k) {
        kids[k].forEach(function (r) {
          if (!C.byId(data[k], r.id)) data[k].push(Object.assign({}, r, { m: stamp(r) }));
        });
      });
      if (pt) { data.pt = (data.pt || []).filter(function (p) { return p.id !== c.id; }); data.pt.push(Object.assign({}, pt, { m: stamp(pt) })); }
      if (rsl) { data.rsl = (data.rsl || []).filter(function (p) { return p.id !== c.id; }); data.rsl.push(Object.assign({}, rsl, { m: stamp(rsl) })); }
      prefs.sel = c.id;
      commit();
    });
  }
  function setStage(d, stage) {
    if (!d || d.stage === stage) return;
    var prev = d;
    var next = Object.assign({}, d, { stage: stage });
    if (stage === "won" || stage === "lost") next.cd = todayYmd(); else delete next.cd;
    if (stage !== "lost") delete next.why;
    if (upsert("deals", next)) {
      undoToast(t("toast.moved", { stage: stageName(stage) }), function () {
        var cur = C.byId(data.deals, prev.id);
        if (cur) upsert("deals", Object.assign({}, prev));
      });
    }
  }
  function doneFup(f) {
    var cur = C.byId(data.fups, f.id);
    if (!cur || cur.done) return;
    upsert("fups", Object.assign({}, cur, { done: todayYmd() }));
    // RS-PF: a creator's request asks what to answer them
    if (window.OrosCrmRs && window.OrosCrmRs.pfKind(cur.id) === "fup") { pfAnswer(cur.id); return; }
    // CD-1: a creator's details wait for Apply or Decline
    if (window.OrosCrmDetails && window.OrosCrmDetails.dtKind(cur.id) === "fup" && !dtAnswered(cur.id)) { dtReview(cur.id); return; }
    actionToast(t("toast.done", { text: cur.text }), t("toast.logIt"), function () {
      logEditor(null, cur.cust, { text: cur.text, deal: cur.deal || "" });
    }, function () {
      var now = C.byId(data.fups, cur.id);
      if (now) { var r = Object.assign({}, now); delete r.done; upsert("fups", r); }
    });
  }
  function snooze(f, days) {
    var cur = C.byId(data.fups, f.id);
    if (!cur) return;
    var base = cur.d < todayYmd() ? todayYmd() : cur.d;
    var d = C.addDays(base, days);
    var prev = Object.assign({}, cur);
    if (upsert("fups", Object.assign({}, cur, { d: d }))) {
      undoToast(t("toast.snoozed", { d: fmtDate(d) }), function () { upsert("fups", prev); });
    }
  }

  // ---------- 4. Other apps (read-only, prefill bridges) ----------
  function shell() {
    try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; }
  }
  var contactsCache = { raw: null, list: [], map: {} };
  function contacts() {
    var raw = null;
    try { raw = localStorage.getItem(CONTACTS_KEY); } catch (e) {}
    if (raw === contactsCache.raw) return contactsCache;
    contactsCache = { raw: raw, list: [], map: {} };
    try {
      var d = JSON.parse(raw || "null");
      var dead = {};
      if (d && Array.isArray(d.deleted)) d.deleted.forEach(function (x) { if (x && typeof x.id === "string") dead[x.id] = 1; });
      if (d && Array.isArray(d.contacts)) d.contacts.forEach(function (c) {
        if (!c || typeof c.id !== "string" || dead[c.id] || c.del) return;
        var row = {
          id: c.id,
          name: contactName(c),
          org: typeof c.org === "string" ? c.org : "",
          phone: firstVal(c.phones),
          email: firstVal(c.emails)
        };
        contactsCache.list.push(row);
        contactsCache.map[c.id] = row;
      });
    } catch (e) {}
    contactsCache.list.sort(function (a, b) { return a.name.localeCompare(b.name, LOCALE); });
    return contactsCache;
  }
  function firstVal(arr) {
    if (!Array.isArray(arr)) return "";
    for (var i = 0; i < arr.length; i++) if (arr[i] && typeof arr[i].v === "string" && arr[i].v.trim()) return arr[i].v.trim();
    return "";
  }
  function contactName(c) {
    var parts = [c.given, c.middle, c.family].filter(function (x) { return typeof x === "string" && x.trim(); });
    if (parts.length) return parts.join(" ").trim();
    if (typeof c.nickname === "string" && c.nickname.trim()) return c.nickname.trim();
    if (typeof c.org === "string" && c.org.trim()) return c.org.trim();
    return "?";
  }
  // A person as shown: live from Contacts when linked and still there.
  function personView(p) {
    var ct = p.c ? contacts().map[p.c] : null;
    return {
      name: ct ? ct.name : p.n,
      phone: ct ? ct.phone : (p.phone || ""),
      email: ct ? ct.email : (p.email || ""),
      linked: !!ct,
      gone: !!p.c && !ct
    };
  }
  function openContact(id) {
    var s = shell();
    if (s && typeof s.__orosOpenContact === "function") s.__orosOpenContact(id);
  }
  function canAddContact() { var s = shell(); return !!(s && typeof s.__orosOpenAt === "function"); }
  function addToContacts(name, email) {
    var s = shell();
    if (s && typeof s.__orosOpenAt === "function") s.__orosOpenAt("contacts", { add: { email: email, name: name } });
  }
  function mailShell() {
    var s = shell();
    if (!s || typeof s.__orosOpenAt !== "function") return null;
    try {
      var d = JSON.parse(localStorage.getItem("oros-mail-data") || "null");
      return d && Array.isArray(d.accounts) && d.accounts.length ? s : null;
    } catch (e) { return null; }
  }
  function writeEmail(to, name) {
    var s = mailShell();
    if (s) {
      var addr = name ? "\"" + name.replace(/[\\"]/g, "\\$&") + "\" <" + to + ">" : to;
      s.__orosOpenAt("mail", { compose: { to: addr } });
      return;
    }
    window.open("mailto:" + encodeURIComponent(to), "_blank", "noopener,noreferrer");
  }
  function openMap(addr, label) {
    var s = shell();
    try {
      if (s && typeof s.__orosOpenMapsQuery === "function") { s.__orosOpenMapsQuery(addr, label || ""); return; }
    } catch (e) {}
    window.open("/maps/?q=" + encodeURIComponent(addr), "_blank", "noopener,noreferrer");
  }
  function canTodo() { var s = shell(); return !!(s && typeof s.__orosOpenAt === "function"); }
  function sendToTodo(f) {
    var s = shell(), c = C.byId(data.cust, f.cust);
    if (!s || typeof s.__orosOpenAt !== "function") return;
    var note = [c ? c.name : "", relDay(f.d) + (f.t ? " " + f.t : "")].filter(Boolean).join(" · ");
    s.__orosOpenAt("todo", { addItems: { from: t("app"), items: [{ text: C.cleanText(f.text, 300), note: note.slice(0, 1000) }] } });
  }


  // ----- Partners across apps (BR-CRM-LINK, crm/links.js) -----
  // Read-only: each app's data only through its own core, parsed once
  // per stored string. CRM writes only its own pt rows (crm/core.js 1.5).
  var STOCK_KEY = "oros-stock-data", TS_KEY = "oros-timesheet-data", PUB_KEY = "oros-publish-data";
  var foreign = {};
  function readForeign(key, parse) {
    var raw = null;
    try { raw = localStorage.getItem(key); } catch (e) {}
    var f = foreign[key] || (foreign[key] = { raw: undefined, data: null });
    if (raw !== f.raw) {
      f.raw = raw;
      try { f.data = raw ? parse(raw) : null; } catch (e) { f.data = null; }
    }
    return f.data;
  }
  function stockData() {
    var S = window.OrosStockCore;
    return S ? readForeign(STOCK_KEY, function (raw) { return S.merge(JSON.parse(raw), null); }) : null;
  }
  function tsData() {
    var T = window.orosTimesheetCore;
    return T ? readForeign(TS_KEY, function (raw) { return T.parse(raw); }) : null;
  }
  function pubData() {
    var P = window.OrosPublishCore;
    return P ? readForeign(PUB_KEY, function (raw) { return P.normalize(JSON.parse(raw)); }) : null;
  }
  // The three cores load only when this device has that app's data, and
  // only when a record page or the matches dialog needs them (the
  // first-open budget of CRM stays as it was). Same ?v= as crm/core.js.
  var CORE_SRC = [[STOCK_KEY, "OrosStockCore", "../stock/core.js"], [TS_KEY, "orosTimesheetCore", "../timesheet/core.js"],
                  [PUB_KEY, "OrosPublishCore", "../publish/core.js"]];
  var coresLoading = null, coresTried = {};   // tried once per page: a failed load is not retried
  function hasKey(k) { try { return !!localStorage.getItem(k); } catch (e) { return false; } }
  function coresMissing() {
    return CORE_SRC.filter(function (x) { return !window[x[1]] && !coresTried[x[2]] && hasKey(x[0]); });
  }
  function loadCores(done) {
    var miss = coresMissing();
    if (!miss.length) { done(); return; }
    if (!coresLoading) {
      var own = document.querySelector('script[src^="core.js"]');
      var v = own ? (own.getAttribute("src").split("?")[1] || "") : "";
      coresLoading = { wait: [] };
      var left = miss.length;
      miss.forEach(function (x) {
        var s = document.createElement("script");
        s.src = x[2] + (v ? "?" + v : "");
        coresTried[x[2]] = 1;
        s.onload = s.onerror = function () {
          if (--left) return;
          var w = coresLoading.wait;
          coresLoading = null;
          w.forEach(function (fn) { fn(); });
        };
        document.head.appendChild(s);
      });
    }
    coresLoading.wait.push(done);
  }
  function linkCands() {
    if (!LK) return [];
    return LK.candidates({ stock: stockData(), ts: tsData(), inv: invData(), pub: pubData() },
      { stock: window.OrosStockCore });
  }
  function invLinks(c) { return C.linksOf(data, c, "inv").map(function (x) { return x.v; }); }
  function linkLabel(x) { return t("lk." + x.k, { n: x.n || 0 }); }
  // pt rows (roles + links): one commit for all; a row whose customer
  // was deleted must come after its tombstone, like upsert
  function savePt(rows) {
    if (!rows.length) return false;
    if (!data.pt) data.pt = [];
    rows.forEach(function (r) {
      var prev = C.byId(data.pt, r.id), next = Object.assign({}, r);
      next.m = stamp(prev);
      if (data.tombs[next.id] && data.tombs[next.id] >= next.m) next.m = data.tombs[next.id] + 1;
      if (prev) data.pt[data.pt.indexOf(prev)] = next; else data.pt.push(next);
    });
    return commit();
  }
  function setLink(custId, key) { return savePt(C.linkMove(data, custId, key)); }

  function renderLinks(box, c) {
    if (!LK) return;
    if (coresMissing().length) {
      // after the cores load, draw again only if this record is still shown
      loadCores(function () { if (prefs.sel === c.id && prefs.tab === "cust" && !document.querySelector("dialog[open]")) renderDetail(); });
      return;
    }
    var cands = linkCands();
    var rows = LK.linked(data, c, cands, pubData());
    if (!rows.length && !cands.length) return;   // nothing in other apps on this device
    var sec = el("div", "sec");
    var h = secHead(t("sec.links"));
    h.appendChild(el("span", "spacer"));
    var add = el("button", "link-btn", t("links.add"));
    add.type = "button";
    add.addEventListener("click", function () { linkPicker(c); });
    h.appendChild(add);
    sec.appendChild(h);
    if (!rows.length) sec.appendChild(el("p", "hint", t("links.none")));
    rows.forEach(function (x) {
      var row = el("div", "person");
      var main = el("div", "row-main");
      main.appendChild(el("div", "row-title", x.gone ? t("lk.gone") : x.name));
      main.appendChild(el("div", "row-sub", linkLabel(x) + (x.auto ? " · " + t("lk.auto") : "") + (x.sub ? " · " + x.sub : "")));
      row.appendChild(main);
      if (!x.auto) row.appendChild(iconBtn("x", t("lk.unlink") + " " + (x.name || ""), function () {
        if (setLink("", x.key)) undoToast(t("lk.undone", { name: x.name || t("lk.gone") }), function () { setLink(c.id, x.key); });
      }, "mini"));
      sec.appendChild(row);
    });
    box.appendChild(sec);
  }


  // ----- Overview (partner card W2, crm/overview.js) -----
  function openIn(app, target) {
    var s = shell();
    if (s && typeof s.__orosOpenAt === "function") s.__orosOpenAt(app, target || {});
  }
  function pieces(q) { return (Math.round(q / 10) / 100).toLocaleString(LOCALE); }
  function curList(map, fn) { return Object.keys(map).sort().map(function (cur) { return fn(cur, map[cur]); }).join(" · "); }
  function renderOverview(pane, c) {
    var OV = window.OrosCrmOverview;
    if (!OV) return;
    var x = OV.build({ data: data, cust: c, today: todayYmd(), nowMs: Date.now(), links: C.linksOf(data, c),
      inv: invData(), I: window.OrosInvoicesCore, alsoInv: invLinks(c),
      stock: stockData(), S: window.OrosStockCore, ts: tsData(), T: window.orosTimesheetCore, pub: pubData(),
      bud: readForeign("oros-budget-data", function (raw) { return JSON.parse(raw); }) });
    function sec(label, app, target) {
      var s = el("div", "sec");
      var h = secHead(label);
      if (app) {
        h.appendChild(el("span", "spacer"));
        var b = el("button", "link-btn", t("ov.open"));
        b.type = "button";
        b.addEventListener("click", function () { openIn(app, target); });
        h.appendChild(b);
      }
      s.appendChild(h);
      pane.appendChild(s);
      return s;
    }
    function line(s, title, sub, late) {
      var row = el("div", "person");
      var m = el("div", "row-main");
      m.appendChild(el("div", "row-title", title));
      if (sub) m.appendChild(el("div", "row-sub" + (late ? " late" : ""), sub));
      row.appendChild(m);
      s.appendChild(row);
    }
    overviewActions(pane, c, x);
    // money, both ways
    var sm = sec(t("ov.money"));
    var ins = Object.keys(x.money["in"]), outs = Object.keys(x.money.out);
    if (!ins.length && !outs.length) sm.appendChild(el("p", "hint", t("ov.even")));
    ins.sort().forEach(function (cur) {
      var v = x.money["in"][cur];
      line(sm, t("ov.in", { v: curMoney(v.open, cur) }), v.overdue > 0 ? t("ov.overdue", { v: curMoney(v.overdue, cur) }) : "", v.overdue > 0);
    });
    outs.sort().forEach(function (cur) {
      var bo = x.bills.open[cur], sub = [];
      if (bo) sub.push(t("ov.outBills", { n: bo.n }));
      if (x.pub.open && x.pub.due[cur]) sub.push(t("ov.outRoy", { n: x.pub.open }));
      if (bo && bo.overdue > 0) sub.push(t("ov.overdue", { v: curMoney(bo.overdue, cur) }));
      line(sm, t("ov.out", { v: curMoney(x.money.out[cur], cur) }), sub.join(" · "), !!(bo && bo.overdue > 0));
    });
    if (x.bills.n) {
      var sb = sec(t("ov.bills"), "invoices", { bills: { crm: c.id, afm: c.afm || "", name: c.name } });
      var bk = Object.keys(x.bills.open);
      line(sb, bk.length ? t("ov.billsOpen", { v: curList(x.bills.open, function (cur, v) { return curMoney(v.open, cur); }) }) : t("ov.billsPaid"),
        t("ov.billsN", { n: x.bills.n, d: fmtDate(x.bills.last) }));
    }
    x.shops.forEach(function (r) {
      var s = sec(t("ov.shops") + " · " + r.name, "stock", { view: "cons" });
      line(s, r.q > 0 ? t("ov.shopLine", { p: r.products, q: pieces(r.q), v: curMoney(r.value, r.cur) }) : t("ov.shopEmpty"),
        r.due ? t("ov.due", { d: fmtDate(r.due) }) : (r.last ? t("ov.last", { d: fmtDate(r.last) }) : t("ov.never")), !!r.due);
      if (r.unbilled.n) {
        line(s, t("ov.unbilled", { n: r.unbilled.n, v: curMoney(r.unbilled.value, r.cur) }), "", true);
        // the invoice opens in Invoices prefilled (BR-INV-NEW), saved only there
        var acts = el("div", "chips"), S = window.OrosStockCore, d = stockData();
        r.unbilled.moves.slice(0, 6).forEach(function (mv) {
          var mvr = null;
          (d && d.moves || []).forEach(function (x) { if (x.id === mv.id) mvr = x; });
          var pre = S && mvr ? S.consInvoice(d, r.id, mvr) : null;
          if (!pre) return;
          if (!pre.crm) pre.crm = c.id;
          var b = el("button", "txt-btn", t("ov.invoiceIt", { d: fmtDate(mv.d) }));
          b.type = "button";
          b.addEventListener("click", function () { openIn("invoices", { "new": pre }); });
          acts.appendChild(b);
        });
        if (acts.firstChild) s.appendChild(acts);
      }
    });
    x.sups.forEach(function (r) {
      var s = sec(t("ov.sups") + " · " + r.name, "stock", { sup: r.id });
      line(s, r.open ? t("ov.supLine", { n: r.open, q: pieces(r.left), v: curMoney(r.value, r.cur) }) : t("ov.supNone"));
    });
    x.work.forEach(function (r) {
      var s = sec(t("ov.work") + " · " + r.name, "timesheet", { client: r.id });
      line(s, r.ms > 0 ? t("ov.workLine", { h: t("ov.h", { n: (Math.round(r.ms / 360000) / 10).toLocaleString(LOCALE) }), v: curMoney(r.amount, r.cur) }) : t("ov.workNone"));
    });
    if (x.pub.titles.length || Object.keys(x.pub.due).length || Object.keys(x.pub.adv).length) {
      // Open: the title itself when there is one, else Royalties (2026-11-08,
      // Chris: «ο τίτλος δεν ανοίγει στο Publishing»); each title opens too.
      var sp = sec(t("ov.pub"), "publish", x.pub.titles.length === 1 ? { title: x.pub.titles[0].id } : { view: "roy" });
      if (x.pub.titles.length) {
        line(sp, t("ov.titles", { n: x.pub.titles.length }), "");
        var tl = el("div", "row-sub");
        x.pub.titles.slice(0, 8).forEach(function (r, i) {
          if (i) tl.appendChild(document.createTextNode(" · "));
          var tb = el("button", "link-btn", r.t);
          tb.type = "button";
          tb.addEventListener("click", function () { openIn("publish", { title: r.id }); });
          tl.appendChild(tb);
        });
        sp.lastChild.querySelector(".row-main").appendChild(tl);
      }
      if (Object.keys(x.pub.due).length) line(sp, t("ov.royDue", { v: curList(x.pub.due, function (cur, v) { return curMoney(v, cur); }) }));
      if (Object.keys(x.pub.adv).length) line(sp, t("ov.adv", { v: curList(x.pub.adv, function (cur, v) { return curMoney(v, cur); }) }));
    }
    renderRs(pane, c);
    renderCd(pane, c);
    if (x.budget.n) {
      var sbu = sec(t("ov.budget"), "budget", {});
      line(sbu, t("ov.budYear", { i: curMoney(x.budget.year.i, x.budget.cur), o: curMoney(x.budget.year.o, x.budget.cur) }),
        t("ov.budAll", { n: x.budget.n, i: curMoney(x.budget.all.i, x.budget.cur), o: curMoney(x.budget.all.o, x.budget.cur) }));
    }
    if (!C.linksOf(data, c).length && !C.rsOf(data, c) && !C.itemsOf(data, c).length && !x.pub.titles.length && !x.bills.n && !x.budget.n) pane.appendChild(el("p", "hint", t("ov.none")));
    renderContracts(pane, c);
    renderItems(pane, c);
    // the relationship itself
    var sr = sec(t("ov.rel"));
    line(sr, lastLine(x.crm.last), x.crm.next ? t("next", { d: relDay(x.crm.next) }) : "", !!(x.crm.next && x.crm.next < todayYmd()));
    if (x.crm.deals) line(sr, t("ov.deals", { n: x.crm.deals, v: money(x.crm.val) }));
  }

  // ----- Revenue Splitter (partner card W6, crm/rs.js) -----
  // The shop's Revenue Splitter is read when the card is drawn (kept 5
  // minutes in memory, never stored) through Connected services; only
  // the link, the beneficiary's exact name, is CRM data (core rsl). What
  // is owed there shows on its own, never inside Money: royalties kept
  // in Publishing for the same person would count twice.
  var RS_TTL = 300000;
  var rsCache = {};                               // account id → { at, p }
  function shopLinks() {
    try { var p = window.parent; return p && p !== window && p.orosLinks && typeof p.orosLinks.call === "function" ? p.orosLinks : null; }
    catch (e) { return null; }
  }
  function shops() {
    var L = shopLinks();
    if (!L) return [];
    try { return L.list("woo"); } catch (e) { return []; }
  }
  function rsErr(code) { var e = new Error(code); e.code = code; return e; }
  function rsRead(acctId, force) {
    var RS = window.OrosCrmRs, L = shopLinks(), hit = rsCache[acctId];
    if (hit && !force && Date.now() - hit.at < RS_TTL) return hit.p;
    if (!RS || !L) return Promise.reject(rsErr("other"));
    var day = todayYmd();
    var p = Promise.resolve(L.call(acctId, [RS.REQ_BAL, RS.reqReport(day), RS.reqMonth(day), RS.reqCopies(day)])).then(function (res) {
      var b = res && res[0], r = res && res[1], mo = res && res[2], cp = res && res[3], code = L.statusCode(b);
      if (code) throw rsErr(code);
      var bal = RS.parseBal(b.data);
      if (!bal) throw rsErr("notfound");
      // GL-SYNC2 W4: this month, and the copies register (Revenue Splitter 1.25+; older: none)
      return { bal: bal, rep: r && !L.statusCode(r) ? RS.parseRep(r.data) : null,
               mon: mo && !L.statusCode(mo) ? RS.parseRep(mo.data) : null,
               cp: cp && !L.statusCode(cp) ? RS.parseCopies(cp.data) : null };
    });
    rsCache[acctId] = { at: Date.now(), p: p };
    p.catch(function () { if (rsCache[acctId] && rsCache[acctId].p === p) delete rsCache[acctId]; });
    return p;
  }
  function rsErrText(e, shop) {
    var c = e && e.code;
    if (c === "keys" || c === "auth" || c === "offline" || c === "notfound") return t("rs.err." + c, { shop: shop });
    return t("rs.err.other", { shop: shop });
  }
  function rsShop(link, list) {
    for (var i = 0; i < list.length; i++) if (link && list[i].id === link.a) return list[i];
    return list[0] || null;
  }
  // names linked to other partners of the same shop
  function rsTaken(custId, acctId) {
    var out = [];
    (data.rsl || []).forEach(function (r) {
      if (r.id === custId || !r.n || !C.byId(data.cust, r.id)) return;
      if ((r.a || "") && acctId && r.a !== acctId) return;
      out = out.concat(r.n);
    });
    return out;
  }
  // the rsl row (one commit), after a tombstone like upsert
  function saveRsl(custId, acctId, names) {
    if (!data.rsl) data.rsl = [];
    var prev = C.byId(data.rsl, custId), next = C.rsRow(custId, acctId, names);
    next.m = stamp(prev);
    if (data.tombs[custId] && data.tombs[custId] >= next.m) next.m = data.tombs[custId] + 1;
    if (prev) data.rsl[data.rsl.indexOf(prev)] = next; else data.rsl.push(next);
    return commit();
  }
  // ----- Linked items (1.9): Kanban cards, Notes pages, Layout and
  // Atelier documents on the partner's card (core ix rows) -----
  function saveIx(custId, items) {
    if (!data.ix) data.ix = [];
    var prev = C.byId(data.ix, custId), next = C.itemsRow(data, custId, items);
    next.m = stamp(prev);
    if (data.tombs[custId] && data.tombs[custId] >= next.m) next.m = data.tombs[custId] + 1;
    if (prev) data.ix[data.ix.indexOf(prev)] = next; else data.ix.push(next);
    return commit();
  }
  function renderItems(pane, c) {
    var items = C.itemsOf(data, c);
    if (!items.length) return;
    var s = el("div", "sec");
    s.appendChild(secHead(t("sec.items")));
    items.forEach(function (it) {
      var row = el("div", "person");
      var main = el("div", "row-main");
      main.appendChild(el("div", "row-title", it.t || t("it." + it.k)));
      main.appendChild(el("div", "row-sub", t("it." + it.k)));
      row.appendChild(main);
      var go = C.itemTarget(it);
      if (go) {
        var b = el("button", "link-btn", t("ov.open"));
        b.type = "button";
        b.addEventListener("click", function () { openIn(go.app, go.target); });
        row.appendChild(b);
      }
      row.appendChild(iconBtn("x", t("lk.unlink") + " " + (it.t || ""), function () {
        var before = C.itemsOf(data, c), key = C.itemKey(it);
        if (saveIx(c.id, before.filter(function (x) { return C.itemKey(x) !== key; }))) {
          undoToast(t("lk.undone", { name: it.t || t("it." + it.k) }), function () { saveIx(c.id, before); });
        }
      }, "mini"));
      s.appendChild(row);
    });
    pane.appendChild(s);
  }
  function renderRs(pane, c) {
    var RS = window.OrosCrmRs, list = shops();
    if (!RS || !list.length) return;
    var link = C.rsOf(data, c), shop = rsShop(link, list);
    var s = el("div", "sec rs-sec"), h = secHead(t("rs.sec"));
    h.appendChild(el("span", "spacer"));
    s.appendChild(h);
    pane.appendChild(s);
    function headBtn(label, fn) {
      var b = el("button", "link-btn", label);
      b.type = "button";
      b.addEventListener("click", fn);
      h.appendChild(b);
    }
    if (!link) {
      headBtn(t("rs.link"), function () { rsPicker(c); });
      s.appendChild(el("p", "hint", t("rs.hint")));
      return;
    }
    var body = el("div", "");
    s.appendChild(body);
    function row(title, sub, late) {
      var r = el("div", "person");
      var m = el("div", "row-main");
      m.appendChild(el("div", "row-title", title));
      if (sub) m.appendChild(el("div", "row-sub" + (late ? " late" : ""), sub));
      r.appendChild(m);
      body.appendChild(r);
    }
    function load(force) {
      body.innerHTML = "";
      body.appendChild(el("p", "hint", t("rs.reading", { shop: shop.name })));
      rsRead(shop.id, force).then(function (got) {
        if (!body.isConnected) return;
        body.innerHTML = "";
        var x = RS.card(got.bal, got.rep, link.n), cur = x.cur || data.prefs.cur;
        row(t("rs.owed", { v: curMoney(x.owed, cur) }), t("rs.parts", { s: curMoney(x.sales, cur), i: curMoney(x.income, cur), p: curMoney(x.payments, cur) }));
        if (x.missing.length) body.appendChild(el("p", "hint late", t("rs.missing", { names: x.missing.join(", ") })));
        if (got.rep) {
          body.appendChild(el("p", "hint", x.titles.length ? t("rs.year", { n: x.titles.length, v: curMoney(x.share, cur) }) : t("rs.noTitles")));
          x.titles.slice(0, 12).forEach(function (r) {
            var bits = [t("rs.sold", { q: r.qty })];
            if (r.free) bits.push(t("rs.free", { n: r.free }));
            bits.push(t("rs.share", { v: curMoney(r.share, cur), p: r.pct.toLocaleString(LOCALE) }));
            if (r.stock !== null) bits.push(r.stock > 0 ? t("rs.stock", { n: r.stock }) : t("rs.out"));
            else if (r.status === "outofstock") bits.push(t("rs.out"));
            row(r.title, bits.join(" · "), r.stock !== null ? r.stock <= 0 : r.status === "outofstock");
          });
          if (x.titles.length > 12) body.appendChild(el("p", "hint", t("rs.more", { n: x.titles.length - 12 })));
        }
        if (got.mon) body.appendChild(el("p", "hint", t("rs.month", { v: curMoney(RS.card(null, got.mon, link.n).share, cur) })));
        if (got.cp) {
          var cps = RS.copiesOf(got.cp, link.n);
          body.appendChild(el("p", "hint", cps.length ? t("rs.copies", { n: cps.length }) : t("rs.noCopies")));
          cps.slice(0, 12).forEach(function (r) {
            var bits = Object.keys(r.kinds).map(function (k) { return t("rs.ck." + k) + " " + r.kinds[k]; });
            row(r.title, t("rs.cpOut", { n: r.out }) + (r.back ? " · " + t("rs.cpBack", { n: r.back }) : "") + (bits.length ? " · " + bits.join(", ") : ""));
          });
          if (cps.length > 12) body.appendChild(el("p", "hint", t("rs.more", { n: cps.length - 12 })));
        }
        body.appendChild(el("p", "hint", t("rs.src", { shop: shop.name, names: link.n.join(", ") })));
      }, function (e) {
        if (!body.isConnected) return;
        body.innerHTML = "";
        body.appendChild(el("p", "hint", rsErrText(e, shop.name)));
      });
    }
    headBtn(t("rs.refresh"), function () { load(true); });
    headBtn(t("rs.change"), function () { rsPicker(c); });
    load(false);
  }
  function rsPicker(c) {
    var RS = window.OrosCrmRs, list = shops();
    if (!RS || !list.length) return;
    var link = C.rsOf(data, c), shop = rsShop(link, list);
    var dlg = makeDialog("crm-rs", true);
    dlg.appendChild(el("h2", "dlg-title", t("rs.pick", { name: c.name })));
    dlg.appendChild(el("p", "hint", t("rs.pickHint")));
    var shopSel = null;
    if (list.length > 1) {
      shopSel = selectEl(list.map(function (a) { return [a.id, a.name]; }), shop.id);
      field(dlg, t("rs.shop"), shopSel);
    }
    var q = field(dlg, t("lk.q"), inp("search", "", 80));
    var box = el("div", "sheet-list");
    dlg.appendChild(box);
    var got = null;
    function mine() {
      var cur = C.rsOf(data, c);
      return cur && (cur.a || shop.id) === shop.id ? cur.n : [];
    }
    function toggle(name) {
      var before = C.rsOf(data, c), names = mine().slice(), i = names.indexOf(name);
      if (i >= 0) names.splice(i, 1);
      else if (names.length >= 5) { showToast(t("rs.max")); return; }
      else names.push(name);
      if (!saveRsl(c.id, shop.id, names)) return;
      undoToast(t(i >= 0 ? "rs.undone" : "rs.done", { name: name }), function () {
        saveRsl(c.id, before ? before.a : "", before ? before.n : []);
      });
      draw();
    }
    function draw() {
      box.innerHTML = "";
      if (!got) return;
      var have = mine(), words = C.fold(q.value.trim()).split(/\s+/).filter(Boolean);
      var all = RS.suggest(got.bal, c, rsTaken(c.id, shop.id));
      if (!all.length) { box.appendChild(el("p", "hint", t("rs.none"))); return; }
      all.filter(function (r) {
        var hay = C.fold(r.name);
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      }).slice(0, 100).forEach(function (r) {
        var on = have.indexOf(r.name) >= 0;
        var b = button("", "sheet-btn" + (on ? " on" : ""), function () { toggle(r.name); });
        b.setAttribute("aria-pressed", on ? "true" : "false");
        var m = el("span", "row-main");
        m.appendChild(el("span", "row-title", r.name));
        var bits = [on ? t("rs.linked") : "", r.why ? t("rs.why." + r.why) : ""];
        m.appendChild(el("span", "row-sub", bits.filter(Boolean).join(" · ")));
        b.appendChild(m);
        box.appendChild(b);
      });
    }
    function load() {
      got = null;
      box.innerHTML = "";
      box.appendChild(el("p", "hint", t("rs.reading", { shop: shop.name })));
      rsRead(shop.id, false).then(function (g) { got = g; draw(); }, function (e) {
        box.innerHTML = "";
        box.appendChild(el("p", "hint", rsErrText(e, shop.name)));
      });
    }
    if (shopSel) shopSel.addEventListener("change", function () { shop = rsShop({ a: shopSel.value }, list); load(); });
    q.addEventListener("input", draw);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    load();
    q.focus();
  }

  // ----- Actions, contracts and the partner folder (partner card W4) -----
  // Each action opens the other app where the work is done; nothing is
  // written there from here (prefills are saved only in that app).
  function overviewActions(pane, c, x) {
    var row = el("div", "chips ov-acts");
    function chip(label, fn) {
      var b = el("button", "txt-btn", label);
      b.type = "button";
      b.addEventListener("click", fn);
      row.appendChild(b);
    }
    if (C.hasRole(data, c, "sup") || x.bills.n) chip(t("ac.bill"), function () { openIn("invoices", { newBill: { crm: c.id, name: c.name, afm: c.afm || "" } }); });
    x.sups.slice(0, 3).forEach(function (r) { chip(t("ac.order") + (x.sups.length > 1 ? " · " + r.name : ""), function () { openIn("stock", { sup: r.id }); }); });
    if (x.shops.length) chip(t("ac.settle"), function () { openIn("stock", { view: "cons" }); });
    x.work.slice(0, 3).forEach(function (r) { chip(t("ac.hours") + (x.work.length > 1 ? " · " + r.name : ""), function () { openIn("timesheet", { client: r.id }); }); });
    if (x.pub.titles.length || C.hasRole(data, c, "auth")) chip(t("ac.roy"), function () { openIn("publish", { view: "roy" }); });
    if (diskApi()) chip(t("ac.folder"), function () { openFolder(c); });
    if (row.firstChild) pane.appendChild(row);
  }
  function diskApi() {
    try {
      var f = window.parent && window.parent !== window ? window.parent.orosFS : null;
      return f && typeof f.write === "function" && typeof f.stat === "function" && typeof f.mkdir === "function" ? f : null;
    } catch (e) { return null; }
  }
  // /internal/CRM/<partner name>: a plain folder in Files, made on demand
  function folderOf(c) {
    var n = String(c.name || "").replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[\s.-]+|[\s.]+$/g, "").slice(0, 60);
    return "/internal/CRM/" + (n || c.id);
  }
  function openFolder(c) {
    var fs = diskApi(), dir = folderOf(c);
    if (!fs) { showToast(t("toast.noDisk")); return; }
    Promise.resolve(fs.stat(dir)).catch(function () { return null; }).then(function (st) {
      return st ? null : Promise.resolve(fs.mkdir("/internal/CRM")).catch(function () {}).then(function () { return fs.mkdir(dir); });
    }).then(function () { openIn("files", { path: dir, dir: true }); }, function () { showToast(t("toast.noDisk")); });
  }
  // A file never replaces another: "name (2).ext" when the name is taken.
  function freePath(fs, dir, name) {
    var dot = name.lastIndexOf("."), base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
    function attempt(i) {
      var p = dir + "/" + (i > 1 ? base + " (" + i + ")" : base) + ext;
      return Promise.resolve(fs.stat(p)).catch(function () { return null; }).then(function (st) { return st && i < 50 ? attempt(i + 1) : p; });
    }
    return attempt(1);
  }
  function fileName(f) {
    var n = String(f && f.name || "file").replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[\s.]+/, "").slice(-100);
    return n || "file";
  }
  function renderContracts(pane, c) {
    var s = el("div", "sec"), h = secHead(t("ct.sec")), today = todayYmd();
    h.appendChild(el("span", "spacer"));
    var add = el("button", "link-btn", t("ct.add"));
    add.type = "button";
    add.addEventListener("click", function () { ctrEditor(null, c); });
    h.appendChild(add);
    s.appendChild(h);
    var list = C.contractsOf(data, c.id, today);
    if (!list.length) s.appendChild(el("p", "hint", t("ct.none")));
    list.forEach(function (k) {
      s.appendChild(ctrRowEl(C.ctrInfo(data, k, today), false));
    });
    pane.appendChild(s);
  }
  // A row written without commit (the caller commits once for all).
  function putRow(key, row) {
    if (!data[key]) data[key] = [];
    var list = data[key], prev = C.byId(list, row.id), next = Object.assign({}, row);
    next.m = stamp(prev);
    if (data.tombs[next.id] && data.tombs[next.id] >= next.m) next.m = data.tombs[next.id] + 1;
    if (prev) list[list.indexOf(prev)] = next; else list.push(next);
    return next;
  }
  // The contract and the follow-up that reminds of its end, in one write.
  // The follow-up is an ordinary one (Agenda, Today, Calendar, reminders):
  // moved with the end day while open, a new one when the end changes
  // after it was done, removed when the end day is taken away.
  // 1.10: the day comes from core ctrFupDay (a later "put off" day
  // wins; none once ended by agreement); force = a new follow-up even
  // when the last one was done for the same end (a decision put off).
  function saveCtr(r, prev) {
    placeCtr(r, prev, false);
    return commit();
  }
  function placeCtr(r, prev, force) {
    var today = todayYmd(), cur = r.fup ? C.byId(data.fups, r.fup) : null, x = C.cxOf(data, r.id);
    if (r.fup && !cur) delete r.fup;
    var day = C.ctrFupDay(r, x, today);
    if (day) {
      var text = ctrFupText(r);
      if (cur && !cur.done) {
        if (cur.d !== day || cur.text !== text || cur.cust !== r.cust) putRow("fups", Object.assign({}, cur, { d: day, text: text, cust: r.cust }));
      } else if (force || !cur || !prev || prev.to !== r.to || prev.rem !== r.rem) {
        var id = C.ctrFupId(r.id);
        if (C.byId(data.fups, id) || data.tombs[id]) id = C.newId(Date.now());
        var f = putRow("fups", { id: id, cust: r.cust, d: day, text: text });
        r.fup = f.id;
      }
    } else if ((!r.to || (x && x.end)) && cur && !cur.done) {
      tomb(cur.id);
      delete r.fup;
    }
    putRow("ctr", r);
  }
  function ctrFupText(r) { return C.cleanText(t("ct.fup", { t: r.t, d: fmtDate(r.to) }), 300); }
  function removeCtr(k) {
    var f = k.fup ? C.byId(data.fups, k.fup) : null, x = C.cxOf(data, k.id);
    tomb(k.id);                 // the cx row shares the id: it goes too
    if (f && !f.done) tomb(f.id); else f = null;
    if (!commit()) return;
    undoToast(t("toast.ctrDel"), function () {
      delete data.tombs[k.id];
      putRow("ctr", k);
      if (x) putRow("cx", x);
      if (f) { delete data.tombs[f.id]; putRow("fups", f); }
      commit();
    });
  }
  function openCtrFile(path) {
    if (!diskApi()) { showToast(t("toast.noDisk")); return; }
    openIn("files", { path: path });
  }
  // Publishing's core loads first (the title list), when it has data here
  function ctrEditor(k, c) { loadCores(function () { ctrEditorNow(k, c); }); }
  function ctrEditorNow(k, c) {
    var dlg = makeDialog("crm-ctr", true);
    var x = k ? Object.assign({}, k) : { cust: c.id, t: "", rem: 30 };
    dlg.appendChild(el("h2", "dlg-title", t(k ? "ct.edit" : "ct.new") + " · " + c.name));
    var title = field(dlg, t("ct.t"), inp("text", x.t, 120, t("ct.tPh")));
    var err = errorHint(dlg);
    dlg.appendChild(err);
    var row = el("div", "fld-row");
    dlg.appendChild(row);
    var from = field(row, t("ct.from"), inp("date", x.from || "", 10));
    var to = field(row, t("ct.to"), inp("date", x.to || "", 10));
    var row2 = el("div", "fld-row");
    dlg.appendChild(row2);
    var rems = [0, 7, 14, 30, 60, 90];
    if (rems.indexOf(x.rem) < 0) rems.push(x.rem);
    var rem = field(row2, t("ct.rem"), selectEl(rems.sort(function (a, b) { return a - b; }).map(function (n) {
      return [String(n), n ? t("ct.remN", { n: n }) : t("ct.rem0")];
    }), String(x.rem)));
    var val = field(row2, t("ct.val", { c: data.prefs.cur }), inp("text", x.val ? (x.val / 100).toLocaleString(LOCALE) : "", 20));
    val.inputMode = "decimal";
    dlg.appendChild(el("p", "hint", t("ct.fupHint")));
    var note = field(dlg, t("ct.note"), area(x.note || "", 2000));
    // 1.10: the format and the Publishing title (core cx)
    var cx0 = (k && C.cxOf(data, k.id)) || {};
    var guess = k ? C.ctrFmt({ cx: [] }, k) : "";
    var row3 = el("div", "fld-row");
    dlg.appendChild(row3);
    var fmtSel = field(row3, t("cx.fmt"), selectEl([["", guess ? t("cx.fmt.auto", { f: t("cx.fmt." + guess) }) : t("cx.fmt.none")], ["p", t("cx.fmt.p")], ["e", t("cx.fmt.e")]], cx0.fmt || ""));
    var pd = pubData(), titles = pd && Array.isArray(pd.titles) ? pd.titles.slice().sort(function (a, b) { return a.t.localeCompare(b.t, LOCALE); }) : null;
    var tiSel = null;
    if (titles && titles.length) {
      var auto = k && !cx0.ti ? C.ctrTitle(data, k, titles) : null;
      var tOpts = [["", auto ? t("cx.ti.auto", { t: auto.t }) : t("cx.ti.none")]].concat(titles.map(function (tt) { return [tt.id, tt.t.slice(0, 80)]; }));
      if (cx0.ti && !titles.some(function (tt) { return tt.id === cx0.ti; })) tOpts.push([cx0.ti, cx0.ti]);
      tiSel = field(row3, t("cx.ti"), selectEl(tOpts, cx0.ti || ""));
    } else if (!titles) dlg.appendChild(el("p", "hint", t("cx.ti.noApp")));
    // the file: picked here, written to the partner's folder only on Save
    var pending = null, fileBox = el("div", "ctr-file");
    function linkBtn(label, fn) {
      var b = el("button", "link-btn", label);
      b.type = "button";
      b.addEventListener("click", fn);
      fileBox.appendChild(b);
    }
    dlg.appendChild(el("span", "dlg-lbl", t("ct.file")));
    dlg.appendChild(fileBox);
    function drawFile() {
      fileBox.innerHTML = "";
      if (x.file) {
        linkBtn(t("ct.openFile") + " · " + x.file.split("/").pop(), function () { dlg.close(); openCtrFile(x.file); });
        linkBtn(t("ct.detach"), function () { delete x.file; drawFile(); });
      } else if (pending) {
        fileBox.appendChild(el("p", "hint", t("ct.pending", { n: fileName(pending) })));
        linkBtn(t("ct.unpick"), function () { pending = null; drawFile(); });
      } else if (diskApi()) {
        linkBtn(t("ct.attach"), function () {
          var host = dialogHost(), acc = ".pdf,application/pdf,image/*,.odt,.docx,.txt";
          var pick = host && typeof host.openFile === "function" ? host.openFile(acc) : localPick(acc);
          Promise.resolve(pick).then(function (f) {
            if (!f) return;
            if (f.size > 20 * 1024 * 1024) { showToast(t("toast.fileBig")); return; }
            pending = f;
            drawFile();
          }, function () {});
        });
      } else fileBox.appendChild(el("p", "hint", t("toast.noDisk")));
    }
    drawFile();

    function save() {
      var tt = C.cleanText(title.value, 120);
      if (!tt) { err.textContent = t("ed.titleReq"); err.hidden = false; title.focus(); return; }
      var cents = val.value.trim() ? C.parseMoney(val.value) : 0;
      if (cents === null) { err.textContent = t("ed.valBad"); err.hidden = false; val.focus(); return; }
      if (C.isYmd(from.value) && C.isYmd(to.value) && to.value < from.value) { err.textContent = t("ct.toBad"); err.hidden = false; to.focus(); return; }
      var r = Object.assign({}, k || { id: C.newId(Date.now()), cust: c.id }, {
        t: tt, from: C.isYmd(from.value) ? from.value : "", to: C.isYmd(to.value) ? to.value : "",
        rem: +rem.value || 0, val: cents, note: C.cleanText(note.value, 2000, true)
      });
      ["from", "to", "val", "note"].forEach(function (f) { if (!r[f]) delete r[f]; });
      if (x.file) r.file = x.file; else delete r.file;
      var cxp = { fmt: fmtSel.value, ti: tiSel ? tiSel.value : (cx0.ti || "") };
      var cxChanged = cxp.fmt !== (cx0.fmt || "") || cxp.ti !== (cx0.ti || "");
      function store(rr) {
        if (cxChanged) cxPut(rr.id, cxp);
        return saveCtr(rr, k);
      }
      dlg.close();
      if (!pending) { store(r); return; }
      var fs = diskApi(), dir = folderOf(c);
      if (!fs) { showToast(t("toast.noDisk")); store(r); return; }
      freePath(fs, dir, fileName(pending)).then(function (p) {
        return fs.write(p, pending).then(function () { return p; });
      }).then(function (p) {
        r.file = p;
        // the dialog was closed: re-read what is stored now before the write
        var now = C.byId(data.ctr || [], r.id);
        if (now && k && now.m !== k.m) r = Object.assign({}, now, { file: p });
        if (store(r)) showToast(t("toast.fileSaved", { p: p.replace(/^\/internal\//, "") }));
      }, function () { showToast(t("toast.noDisk")); store(r); });
    }
    actions(dlg, save, k ? function () { dlg.close(); removeCtr(k); } : null);
    showDialog(dlg);
    title.focus();
  }

  // ----- Contracts everywhere (1.10, CTR-ALL) -----
  // One contract's line (the partner card, the Contracts tab): its
  // state in words, then the format, the start, the value, the file.
  var CTR_FILTERS = ["needs", "soon", "ended", "term", "all"];
  function ctrStText(r) {
    var k = r.ctr;
    if (r.st === "term") return t("cx.st.term", { d: fmtDate(r.x.end) });
    if (r.perp) return t("cx.st.perp");
    if (r.st === "ended") return t("cx.st.ended", { d: fmtDate(k.to) });
    if (r.st === "soon") return r.days === 0 ? t("cx.st.today") : t("cx.st.soon", { d: fmtDate(k.to), n: r.days });
    return k.to ? t("ct.until", { d: fmtDate(k.to) }) : t("ct.noEnd");
  }
  function ctrRowEl(r, showWho) {
    var k = r.ctr, bits = [];
    if (showWho && r.who) bits.push(r.who);
    if (r.fmt) bits.push(t("cx.fmt." + r.fmt));
    if (!showWho && k.from) bits.push(t("ct.fromD", { d: fmtDate(k.from) }));
    if (!showWho && k.val) bits.push(money(k.val));
    if (r.snooze) bits.push(t("cx.st.snz", { d: fmtDate(r.snooze) }));
    var row = el("button", "person ctr-row" + (r.st === "ended" || r.st === "term" ? " ended" : ""));
    row.type = "button";
    row.addEventListener("click", function () { ctrActions(k.id); });
    var m = el("span", "row-main");
    m.appendChild(el("span", "row-title", k.t));
    var sub = el("span", "row-sub");
    sub.appendChild(el("span", r.needs ? "late" : "", ctrStText(r)));
    if (bits.length) sub.appendChild(document.createTextNode(" · " + bits.join(" · ")));
    m.appendChild(sub);
    row.appendChild(m);
    return row;
  }
  function prodBtn() {
    var pr = el("button", "link-btn", t("pd.open"));
    pr.type = "button";
    pr.addEventListener("click", prodDialog);
    return pr;
  }
  // The Contracts tab: every contract, those that need a decision first
  function renderCtrs() {
    var box = $("view-ctr");
    box.innerHTML = "";
    var today = todayYmd(), all = C.ctrAll(data, today);
    if (!all.length) {
      var e = el("div", "empty");
      e.appendChild(el("p", "", t("cx.emptyAll")));
      box.appendChild(e);
      // The production stage and the creator details need no contract:
      // keep their buttons reachable
      if (shops().length) {
        var ec = el("div", "chips");
        var es = el("button", "link-btn", t("cx.portal"));
        es.type = "button";
        es.addEventListener("click", portalDialog);
        ec.appendChild(es);
        if (window.OrosCrmProd) ec.appendChild(prodBtn());
        box.appendChild(ec);
      }
      return;
    }
    var chips = el("div", "chips");
    CTR_FILTERS.forEach(function (f) {
      var n = f === "all" ? all.length : C.ctrAll(data, today, f).length;
      if (!n && f !== "needs" && f !== "all") return;
      var b = el("button", "chip" + (prefs.cf === f ? " on" : ""), t("cx.f." + f) + " · " + n);
      b.type = "button";
      b.setAttribute("aria-pressed", prefs.cf === f ? "true" : "false");
      b.addEventListener("click", function () { prefs.cf = f; savePrefs(); renderCtrs(); });
      chips.appendChild(b);
    });
    // RIGHTS (1.11): the Rights view, its count = what is sold with no running right
    var rb = rightsNow(), rn = rb ? rb.sold.length : 0;
    var rc = el("button", "chip" + (prefs.cf === "rights" ? " on" : ""), t("rt.chip") + (rn ? " · " + rn : ""));
    rc.type = "button";
    rc.setAttribute("aria-pressed", prefs.cf === "rights" ? "true" : "false");
    rc.addEventListener("click", function () { prefs.cf = "rights"; savePrefs(); renderCtrs(); });
    chips.appendChild(rc);
    if (shops().length) {
      var send = el("button", "link-btn", t("cx.portal"));
      send.type = "button";
      send.addEventListener("click", portalDialog);
      chips.appendChild(send);
      if (window.OrosCrmProd) chips.appendChild(prodBtn());
    }
    box.appendChild(chips);
    if (prefs.cf === "rights") { renderRights(box, rb); return; }
    var list = prefs.cf === "all" ? all : C.ctrAll(data, today, prefs.cf);
    var rows = el("div", "rows");
    if (!list.length) rows.appendChild(el("p", "hint", t("cx.empty")));
    list.forEach(function (r) { rows.appendChild(ctrRowEl(r, true)); });
    box.appendChild(rows);
  }

  // ----- Rights (1.11, RIGHTS) -----
  // What each contract grants (crm/core.js rt, filled in through orOS
  // Gate or the Assistant), matched to Publishing's titles (read only,
  // through its own core): the three flags, then every title.
  // null = Publishing's core or data is not on this device.
  function rightsNow() {
    var pd = pubData();
    if (!pd && coresMissing().some(function (x) { return x[0] === PUB_KEY; })) {
      loadCores(function () { if (prefs.tab === "ctr" && pubData()) renderCtrs(); });
      return null;
    }
    return pd ? C.rightsBoard(data, todayYmd(), pd.titles || []) : null;
  }
  var RT_MARK = { granted: "✓", consent: "±", free: "○", none: "–", "": "–" };
  function rtLine(row, sub, fn) {
    var b = el("button", "person ctr-row");
    b.type = "button";
    b.addEventListener("click", fn);
    var m = el("span", "row-main");
    m.appendChild(el("span", "row-title", row));
    if (sub) m.appendChild(el("span", "row-sub", sub));
    b.appendChild(m);
    return b;
  }
  function rtOpen(ctrId) { return function () { if (ctrId) ctrActions(ctrId); }; }
  function rtShop(x) {
    var p = x.price > 0 ? t("rt.paid", { v: money(Math.round(x.price * 100)), id: x.wp }) : t("rt.gratis", { id: x.wp });
    return t("rt.f." + x.f) + " · " + p;
  }
  function rtSection(box, title, hint, rows) {
    var s = el("div", "sec");
    s.appendChild(secHead(title + " · " + rows.length));
    if (hint) s.appendChild(el("p", "hint", hint));
    var list = el("div", "rows");
    if (!rows.length) list.appendChild(el("p", "hint", t("rt.none")));
    rows.forEach(function (n) { list.appendChild(n); });
    s.appendChild(list);
    box.appendChild(s);
  }
  function renderRights(box, b) {
    if (!b) { box.appendChild(el("p", "hint", t("rt.noPub"))); return; }
    rtSection(box, t("rt.sold"), t("rt.soldHint"), b.sold.map(function (x) {
      return rtLine(x.t, rtShop(x), rtOpen(x.ctr));
    }));
    rtSection(box, t("rt.unrel"), t("rt.unrelHint"), b.unreleased.map(function (x) {
      return rtLine(x.t, t("rt.f." + x.f), rtOpen(x.ctr));
    }));
    rtSection(box, t("rt.renew"), "", b.renew.map(function (x) {
      var bits = [ctrStText(x.info), x.so ? t("rt.after.so", { n: x.so }) : t("rt.after.no")];
      if (x.ext === "agree") bits.push(t("rt.after.ext"));
      return rtLine(x.info.ctr.t, bits.join(" · "), rtOpen(x.info.ctr.id));
    }));
    if (b.freeCc.length) rtSection(box, t("rt.free"), t("rt.freeHint"), b.freeCc.map(function (x) {
      return rtLine(x.t, rtShop(x), rtOpen(x.ctr));
    }));
    var all = el("div", "sec");
    all.appendChild(secHead(t("rt.all") + " · " + b.titles.length));
    all.appendChild(el("p", "hint", t("rt.legend")));
    var rows = el("div", "rows");
    b.titles.forEach(function (x) {
      var marks = C.RT_RIGHTS.map(function (k) { return t("rt.r." + k) + " " + RT_MARK[x.best[k]]; }).join(" · ");
      rows.appendChild(rtLine(x.t, marks, rtOpen(x.list[0] && x.list[0].ctr.id)));
    });
    all.appendChild(rows);
    if (b.unfilled || b.unlinked) all.appendChild(el("p", "hint", t("rt.left", { n: b.unfilled, u: b.unlinked })));
    box.appendChild(all);
  }
  // The contract card's Rights: one chip per term recorded
  function rightsChips(k) {
    var x = C.rtOf(data, k.id), wrap = el("div", "chips rt-chips");
    if (!x || Object.keys(x).length <= 2) { wrap.appendChild(el("p", "hint", t("rt.unset"))); return wrap; }
    var bits = [];
    if (x.tpl) bits.push(t("rt.tpl", { v: x.tpl }));
    if (x.grant) bits.push(t("rt.g." + x.grant));
    var cov = C.rtCovers(data, k);
    if (cov.length) bits.push(t("rt.cov", { v: cov.map(function (f) { return t("rt.cov." + f); }).join(", ") }));
    C.RT_RIGHTS.forEach(function (r) {
      var s = C.rtStatus(data, k, r);
      if (!s || s === "none") return;
      var e = x.r && x.r[r];
      bits.push(t("rt.r." + r) + ": " + t("rt.s." + s) + (e && e.sh ? " " + e.sh : ""));
    });
    if (x.ter) bits.push(t("rt.ter." + x.ter));
    if (x.so) bits.push(t("rt.so", { n: x.so }));
    if (x.cd) bits.push(t("rt.cd", { n: x.cd }));
    if (x.ext === "agree") bits.push(t("rt.ext"));
    if (x.cc) bits.push(t(x.ccp ? "rt.ccp" : "rt.cc"));
    if (x.rev) bits.push(t("rt.rev"));
    if (x.src) bits.push(t("rt.src." + x.src));
    if (x.chk) bits.push(t("rt.chk", { d: fmtDate(x.chk) }));
    bits.forEach(function (s) { wrap.appendChild(el("span", "chip tag", s)); });
    if (x.note) wrap.appendChild(el("p", "hint", x.note));
    return wrap;
  }

  // A quick action: the ctr, cx and follow-up rows it changes in one
  // commit, with Undo putting the earlier copies back (fresh stamps).
  // The cx row shares the contract's id, so it is never tombed here.
  function ctrDo(k, change, toastText) {
    var x0 = C.cxOf(data, k.id), f0 = k.fup ? C.byId(data.fups, k.fup) : null;
    var before = { k: Object.assign({}, k), x: x0 ? JSON.parse(JSON.stringify(x0)) : null, f: f0 ? Object.assign({}, f0) : null };
    var r = Object.assign({}, k);
    var force = change(r);
    placeCtr(r, k, !!force);
    var made = r.fup && r.fup !== k.fup ? r.fup : "";
    if (!commit()) return false;
    undoToast(toastText, function () {
      putRow("ctr", before.k);
      putRow("cx", before.x || { id: k.id });
      if (made && made !== (before.f && before.f.id)) tomb(made);
      if (before.f) { delete data.tombs[before.f.id]; putRow("fups", before.f); }
      commit();
    });
    return true;
  }
  function cxPut(ctrId, patch, entry) {
    var r = C.cxRow(data, ctrId, patch, entry);
    if (r) putRow("cx", r);
  }
  // Only a record of what was done (an email drafted, a call, a card)
  function ctrLog(k, kind) {
    cxPut(k.id, null, { d: todayYmd(), k: kind });
    commit();
  }
  function renewCtr(k, to) {
    return ctrDo(k, function (r) {
      cxPut(k.id, null, { d: todayYmd(), k: "renew", v: to, p: k.to });
      r.to = to;
    }, t("cx.toast.renew", { d: fmtDate(to) }));
  }
  function postCtr(k, day) {
    return ctrDo(k, function () {
      cxPut(k.id, null, { d: todayYmd(), k: "post", v: day });
      return true;
    }, t("cx.toast.post", { d: fmtDate(day) }));
  }
  function endCtr(k, day, note) {
    return ctrDo(k, function () {
      cxPut(k.id, { end: day }, { d: todayYmd(), k: "end", v: day, n: note });
    }, t("cx.toast.end"));
  }
  function reopenCtr(k) {
    return ctrDo(k, function () {
      cxPut(k.id, { end: "" }, { d: todayYmd(), k: "reopen" });
      return true;
    }, t("cx.toast.reopen"));
  }
  // A day picker: cb(day) with a day after min (YYYY-MM-DD)
  function dayDialog(title, value, min, badText, cb) {
    var dlg = makeDialog("crm-ctrday");
    dlg.appendChild(el("h2", "dlg-title", title));
    var d = field(dlg, "", inp("date", value, 10));
    d.min = C.addDays(min, 1);
    var err = errorHint(dlg);
    dlg.appendChild(err);
    function ok() {
      if (!C.isYmd(d.value) || d.value <= min) { err.textContent = badText; err.hidden = false; d.focus(); return; }
      dlg.close();
      cb(d.value);
    }
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(t("cx.ok"), "primary", ok));
    dlg.appendChild(acts);
    showDialog(dlg);
    d.focus();
  }
  function endDialog(k) {
    var dlg = makeDialog("crm-ctrend");
    dlg.appendChild(el("h2", "dlg-title", t("cx.endT", { t: k.t })));
    var d = field(dlg, t("cx.endD"), inp("date", todayYmd(), 10));
    var n = field(dlg, t("cx.endN"), area("", 300));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(t("cx.endOk"), "danger-fill", function () {
      if (!C.isYmd(d.value)) { d.focus(); return; }
      dlg.close();
      endCtr(k, d.value, C.cleanText(n.value, 300));
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
    n.focus();
  }
  function noteDialog(k) {
    var dlg = makeDialog("crm-ctrnote");
    dlg.appendChild(el("h2", "dlg-title", t("cx.noteT", { t: k.t })));
    var n = field(dlg, "", area("", 300));
    actions(dlg, function () {
      var v = C.cleanText(n.value, 300);
      if (!v) { n.focus(); return; }
      dlg.close();
      cxPut(k.id, null, { d: todayYmd(), k: "note", n: v });
      if (commit()) showToast(t("cx.toast.note"));
    }, null);
    showDialog(dlg);
    n.focus();
  }
  function ctrFmtWord(r) { return r.fmt ? " (" + t("cx.fmt." + r.fmt) + ")" : ""; }
  // An email to the partner, as a draft in Mail (never sent from here)
  function ctrMail(r) {
    var c = r.cust, k = r.ctr;
    var vars = { name: (c.name || "").split(" ")[0], b: r.book || k.t, f: ctrFmtWord(r), d: fmtDate(k.to) };
    var subject = t("cx.mailS", vars), body = t(r.st === "ended" ? "cx.mailBEnded" : "cx.mailB", vars);
    var s = mailShell();
    if (s) {
      var addr = c.name ? "\"" + c.name.replace(/[\\"]/g, "\\$&") + "\" <" + c.email + ">" : c.email;
      s.__orosOpenAt("mail", { compose: { to: addr, subject: subject, body: body } });
    } else {
      window.open("mailto:" + encodeURIComponent(c.email) + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body), "_blank", "noopener,noreferrer");
    }
    ctrLog(k, "mail");
  }
  // A Kanban card due on the end day (or today once it has passed):
  // Kanban's own quick-add, filled; nothing is written there from here.
  function ctrTask(r) {
    var k = r.ctr, today = todayYmd(), due = k.to && k.to >= today ? k.to : today;
    openIn("kanban", { asNew: { board: (data.cset && data.cset.kb) || "", title: t("cx.taskT", { b: r.book || k.t, f: ctrFmtWord(r), d: fmtDate(due) }),
                                note: [r.who, ctrStText(r)].filter(Boolean).join(" · "), due: due } });
    ctrLog(k, "task");
  }
  function histText(e) {
    var w = t("cx.h." + e.k, { v: e.v ? fmtDate(e.v) : "", p: e.p ? fmtDate(e.p) : "" });
    return fmtDate(e.d) + " · " + w + (e.n ? ": " + e.n : "");
  }
  function renewAsk(k) {
    var today = todayYmd(), base = k.to || k.from || today, min = k.to && k.to > today ? k.to : today;
    dayDialog(t("cx.renewT", { t: k.t }), C.addYears(base, 3), min, k.to && k.to > today ? t("cx.renewBad", { d: fmtDate(k.to) }) : t("cx.dayBad"), function (d) { renewCtr(k, d); });
  }
  function postAsk(k, days) {
    var today = todayYmd();
    dayDialog(t("cx.postT", { t: k.t }), C.addDays(today, days), today, t("cx.dayBad"), function (d) { postCtr(k, d); });
  }
  // From another app's button (Publishing, Today, Calendar): the one
  // action, always through its own dialog here (nothing is changed by
  // the link itself); "" or an action that does not fit = all of them.
  function ctrQuick(k, what) {
    var c = C.byId(data.cust, k.cust), r = C.ctrInfo(data, k, todayYmd());
    var open = r.st !== "term";
    if (what === "renew" && open) renewAsk(k);
    else if (what === "post" && open) postAsk(k, 7);
    else if (what === "end" && open) endDialog(k);
    else if (what === "mail" && c && c.email) ctrMail(r);
    else if (what === "task") ctrTask(r);
    else if (what === "note") noteDialog(k);
    else ctrActions(k.id);
  }
  // The quick actions of one contract (opened from every app)
  function ctrActions(id) {
    var k = C.byId(data.ctr || [], id), c = k ? C.byId(data.cust, k.cust) : null;
    if (!k || !c) { showToast(t("toast.gone")); return; }
    var today = todayYmd(), r = C.ctrInfo(data, k, today);
    var dlg = makeDialog("crm-ctract", true);
    dlg.appendChild(el("h2", "dlg-title", k.t));
    dlg.appendChild(el("p", "dlg-sub" + (r.needs ? " late" : ""), [c.name, ctrStText(r), r.snooze ? t("cx.st.snz", { d: fmtDate(r.snooze) }) : ""].filter(Boolean).join(" · ")));
    var list = el("div", "sheet-list");
    function item(icon, label, fn) {
      var b = button("", "sheet-btn", function () { dlg.close(); fn(); });
      b.innerHTML = UI[icon] || "";
      b.appendChild(el("span", "", label));
      list.appendChild(b);
    }
    if (r.st !== "term") {
      var base = k.to || k.from || today;
      if (k.to || k.from) {
        item("clock", t("cx.renew3"), function () { renewCtr(k, C.addYears(base, 3)); });
        item("clock", t("cx.renew5"), function () { renewCtr(k, C.addYears(base, 5)); });
      }
      item("clock", t("cx.renewD"), function () { renewAsk(k); });
      if (r.st === "soon" || r.st === "ended" || r.snooze) {
        item("clock", t("cx.post7"), function () { postCtr(k, C.addDays(today, 7)); });
        item("clock", t("cx.post30"), function () { postCtr(k, C.addDays(today, 30)); });
        item("clock", t("cx.postD"), function () { postAsk(k, 14); });
      }
      item("x", t("cx.end"), function () { endDialog(k); });
    } else item("back", t("cx.reopen"), function () { reopenCtr(k); });
    if (c.email) item("mail", t("cx.mail", { name: c.name }), function () { ctrMail(r); });
    if (c.phone) {
      var call = el("a", "dlg-btn sheet-btn tel-btn");
      call.href = telHref(c.phone);
      call.innerHTML = UI.call;
      call.appendChild(el("span", "", t("cx.call", { name: c.name })));
      call.addEventListener("click", function () { dlg.close(); ctrLog(k, "call"); });
      list.appendChild(call);
    }
    if (k.file) item("doc", t("cx.file"), function () { openCtrFile(k.file); });
    item("todo", t("cx.task"), function () { ctrTask(r); });
    item("note", t("cx.note"), function () { noteDialog(k); });
    item("edit", t("cx.edit"), function () { ctrEditor(k, c); });
    item("users", t("cx.partner"), function () { prefs.sub = "ov"; selectCust(c.id); });
    dlg.appendChild(list);
    dlg.appendChild(el("span", "dlg-lbl", t("rt.sec")));
    dlg.appendChild(rightsChips(k));
    if (r.hist.length) {
      dlg.appendChild(el("span", "dlg-lbl", t("cx.hist")));
      var h = el("ul", "ctr-hist");
      r.hist.slice().reverse().forEach(function (e) { h.appendChild(el("li", "", histText(e))); });
      dlg.appendChild(h);
    }
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // Contracts made by the Assistant or orOS Gate (and those before 1.10)
  // get the follow-up that reminds of their end (core ctrHeal): a fixed
  // id per contract, so two devices doing it at once write the same row.
  function healCtrs() {
    var plan = C.ctrHeal(data, todayYmd());
    if (!plan.length) return;
    plan.forEach(function (p) {
      var r = Object.assign({}, p.ctr);
      var f = putRow("fups", { id: p.fup, cust: r.cust, d: p.d, text: ctrFupText(r) });
      r.fup = f.id;
      putRow("ctr", r);
    });
    commit();
  }

  // ----- Contracts in the shop's Revenue Splitter (1.14+, Author Portal) -----
  // CTR-ALL sends the list by hand; RS-CTR adds (Revenue Splitter 1.14
  // hand-off, 2026-11-11): one list per shop (only that shop's linked
  // partners, crm/core.js portalPlan), the rows the shop did not take
  // with their reason, the contracts left out (no link, no start day),
  // and, when the shop has a write key in Settings › Connected services
  // (adding it is the yes), the list goes again on its own after a
  // change. Renewal requests are pulled while CRM is open (every 10
  // minutes): each becomes a follow-up for today and a note on the
  // partner's card, committed BEFORE the shop is told ("oros"), so an
  // interruption loses nothing; a done or deleted follow-up closes it.
  var RC_WAIT = 4000, RQ_EVERY = 600000;
  var rcTimer = null, rcLast = {}, rcErr = {}, rcSent = {}, rqAt = 0, rqBusy = false, rqLeft = {}, rqNoWrite = {};
  function firstShop() { var l = shops(); return l[0] ? l[0].id : ""; }
  // the shops at least one partner is linked to (no shop = the first)
  function rsShops() {
    var list = shops(), first = list[0] ? list[0].id : "", ids = {}, all = list.map(function (a) { return a.id; });
    // KB-CREATORS: a link to a shop no longer in Connected services counts for the first
    (data.rsl || []).forEach(function (r) { if (r.n && C.byId(data.cust, r.id)) ids[r.a && all.indexOf(r.a) >= 0 ? r.a : first] = 1; });
    return list.filter(function (a) { return ids[a.id]; });
  }
  // RS-CTR: the contracts routes take only the shop's contracts key
  function hasRsKey(shop) {
    var L = shopLinks();
    if (!L || typeof L.hasRsKey !== "function") return Promise.resolve(false);
    return Promise.resolve(L.hasRsKey(shop.id)).catch(function () { return false; });
  }
  function shopPlan(shop) { return C.portalPlan(data, todayYmd(), shop.id, firstShop()); }
  function pushCtr(shop) {
    var RS = window.OrosCrmRs, L = shopLinks();
    if (!RS || !L) return Promise.reject(rsErr("other"));
    var x = shopPlan(shop), sent = JSON.stringify(x.body.contracts);
    return Promise.resolve(L.call(shop.id, [RS.reqPushCtr(x.body)])).then(function (res) {
      var r = res && res[0], code = L.statusCode(r);
      if (code) throw rsErr(code === "notfound" ? "old" : code);
      var got = RS.parseSaved(r.data);
      if (!got) throw rsErr("old");
      var out = { saved: got.saved, skipped: got.skipped, n: x.body.contracts.length, at: Date.now() };
      rcLast[shop.id] = out;
      rcSent[shop.id] = sent;
      delete rcErr[shop.id];
      return out;
    }).catch(function (e) {
      rcErr[shop.id] = (e && e.code) || "other";
      throw e;
    });
  }
  function rcErrText(code, shop) {
    var name = shop.name || shop.site;
    if (code === "old") return t("cx.portalOld", { shop: name });
    if (code === "auth" || code === "offline" || code === "keys" || code === "big" || code === "rskey" || code === "busy") return t("rc.err." + code, { shop: name });
    return t("rc.err.other", { shop: name });
  }
  // after every commit: a shop with a contracts key gets its list again
  // when it differs from what this page last sent there
  function ctrChanged() {
    if (!window.OrosCrmRs || !shopLinks()) return;
    clearTimeout(rcTimer);
    rcTimer = setTimeout(function () {
      rsShops().reduce(function (p, shop) {
        return p.then(function () {
          if (rcSent[shop.id] === JSON.stringify(shopPlan(shop).body.contracts)) return false;
          return hasRsKey(shop);
        }).then(function (wk) {
          if (!wk) return;
          return pushCtr(shop).then(function (r) {
            if (r.skipped.length) showToast(t("rc.autoSkip", { shop: shop.name || shop.site, n: r.skipped.length }));
          }, function (e) {
            if (!(e && e.code === "offline")) showToast(t("rc.autoFail", { shop: shop.name || shop.site }));
          });
        });
      }, Promise.resolve()).catch(function () {});
    }, RC_WAIT);
  }
  function ctrLabel(id) {
    var k = C.byId(data.ctr || [], id), cu = k ? C.byId(data.cust, k.cust) : null;
    return k ? k.t + (cu ? " · " + C.custName(cu) : "") : id;
  }
  function portalDialog() {
    var RS = window.OrosCrmRs, list = shops(), L = shopLinks();
    if (!list.length || !L || !RS) { showToast(t("cx.portalNone")); return; }
    var dlg = makeDialog("crm-portal", true);
    dlg.appendChild(el("h2", "dlg-title", t("cx.portalT")));
    dlg.appendChild(el("p", "hint", t("cx.portalHint")));
    var shop = rsShops()[0] || list[0], shopSel = null;
    if (list.length > 1) {
      shopSel = selectEl(list.map(function (a) { return [a.id, a.name || a.site]; }), shop.id);
      field(dlg, t("cx.portalShop"), shopSel);
    }
    var body = el("div", "");
    dlg.appendChild(body);
    var busy = false, send = null;
    function line(text, cls) { body.appendChild(el("p", "hint" + (cls ? " " + cls : ""), text)); }
    function draw() {
      body.innerHTML = "";
      var x = shopPlan(shop);
      line(x.body.contracts.length ? t("rc.n", { n: x.body.contracts.length }) : t("rc.none"));
      x.left.forEach(function (l) { line(t("rc.left." + l.why, { t: ctrLabel(l.id) }), "late"); });
      var wkLine = el("p", "hint", "");
      body.appendChild(wkLine);
      hasRsKey(shop).then(function (wk) {
        if (wkLine.isConnected) wkLine.textContent = t(wk ? "rc.wkOn" : "rc.wkOff", { shop: shop.name || shop.site });
      });
      var last = rcLast[shop.id];
      if (rcErr[shop.id]) line(rcErrText(rcErr[shop.id], shop), "late");
      else if (last) {
        line(t("rc.done", { n: last.saved, time: new Date(last.at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false }) }));
        if (last.skipped.length) {
          line(t("rc.skipped"), "late");
          last.skipped.forEach(function (k) { line(ctrLabel(k.id) + " · " + t("rc.why." + k.why), "late"); });
        }
      }
      var left = rqLeft[shop.id] || [];
      if (left.length) {
        line(t("rc.rqLeft"), "late");
        left.slice(0, 20).forEach(function (q) { line([q.ben, q.title].filter(Boolean).join(" · ")); });
      }
      if (rqNoWrite[shop.id]) line(t("rq.noWrite", { shop: shop.name || shop.site }), "late");
      var pl = pfLeft[shop.id] || [];
      if (pl.length) {
        line(t("pf.left"), "late");
        pl.slice(0, 20).forEach(function (q) { line([q.ben, q.type === "copies" ? q.title : ""].filter(Boolean).join(" · ")); });
      }
      if (pfNoWrite[shop.id]) line(t("pf.noWrite", { shop: shop.name || shop.site }), "late");
      var dl = dtLeft[shop.id] || [];
      if (dl.length) {
        line(t("dt.left"), "late");
        dl.slice(0, 20).forEach(function (q) { line(q.ben); });
      }
      if (dtNoWrite[shop.id]) line(t("dt.noWrite", { shop: shop.name || shop.site }), "late");
      if (send) {
        send.textContent = t("cx.portalSend", { n: x.body.contracts.length });
        // Reached without contracts (for the creator details): never send
        // an empty list over the shop's
        send.hidden = !x.body.contracts.length;
      }
    }
    if (shopSel) shopSel.addEventListener("change", function () { shop = rsShop({ a: shopSel.value }, list); draw(); });
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    send = button(t("cx.portalSend", { n: 0 }), "primary", function () {
      if (busy) return;
      busy = true;
      send.disabled = true;
      send.textContent = t("rc.sending");
      pushCtr(shop).catch(function () {}).then(function () {
        busy = false;
        send.disabled = false;
        if (dlg.isConnected) draw();
      });
    });
    acts.appendChild(send);
    dtPrefillBlock(dlg, function () { return shop; });
    dlg.appendChild(acts);
    showDialog(dlg);
    draw();
  }
  // Renewal requests (Author Portal): pulled, imported, then marked
  function pullRequests(force) {
    var RS = window.OrosCrmRs, L = shopLinks();
    if (!RS || !L || rqBusy) return;
    if (!force && Date.now() - rqAt < RQ_EVERY) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    var list = rsShops();
    if (!list.length) return;
    rqBusy = true;
    rqAt = Date.now();
    list.reduce(function (p, shop) {
      return p.then(function () { return pullShop(shop); }).catch(function () {});
    }, Promise.resolve()).then(function () { rqBusy = false; prodChanged(true); });
  }
  function pullShop(shop) {
    var RS = window.OrosCrmRs, L = shopLinks();
    return hasRsKey(shop).then(function (k) {
      // no contracts key: nothing to pull. RS-PF (1.18.0): the creator
      // requests come in the same call (an older shop answers them 404)
      // CD-1 (1.31.0): the details requests too
      var D = window.OrosCrmDetails, reqs = [RS.REQ_RQ_NEW, RS.REQ_RQ_OROS, RS.REQ_PF_NEW, RS.REQ_PF_OROS];
      if (D) reqs = reqs.concat([D.REQ_DT_NEW, D.REQ_DT_OROS]);
      return k ? L.call(shop.id, reqs) : null;
    }).then(function (res) {
      if (!res) return;
      return pullContracts(shop, res).then(function () { return pullProfile(shop, res.slice(2)); })
        .then(function () { return pullDetails(shop, res.slice(4)); });
    });
  }
  function pullContracts(shop, res) {
    var RS = window.OrosCrmRs, L = shopLinks();
    return Promise.resolve().then(function () {
      var fresh = res && res[0] && !L.statusCode(res[0]) ? RS.parseRequests(res[0].data) : null;
      var taken = res && res[1] && !L.statusCode(res[1]) ? RS.parseRequests(res[1].data) : null;
      if (!fresh && !taken) return;              // an older Revenue Splitter: nothing to pull
      var marks = [];
      if (fresh) {
        var x = RS.importPlan(data, shop.id, firstShop(), fresh), added = 0, today = todayYmd();
        x.plan.forEach(function (it) {
          if (it.have) return;
          var title = it.req.title || (it.ctr && it.ctr.t) || t("rq.untitled");
          putRow("fups", { id: it.ids.fup, cust: it.cust.id, d: today, text: C.cleanText(t("rq.fup", { t: title }), 300) });
          putRow("acts", { id: it.ids.act, cust: it.cust.id, k: "note", at: it.req.at || Date.now(), who: it.req.ben,
                           text: C.cleanText(t("rq.act", { t: title }) + (it.req.note ? "\n" + it.req.note : ""), 2000, true) });
          added++;
        });
        if (added && !commit()) return;          // nothing is marked: the next pull tries again
        if (added) showToast(t("rq.toast", { n: added }));
        x.plan.forEach(function (it) { marks.push([it.req.id, "oros"]); });
        rqLeft[shop.id] = x.left;
      }
      if (taken) RS.closeList(data, shop.id, taken).forEach(function (id) { marks.push([id, "closed"]); });
      return markRequests(shop, marks);
    });
  }
  // RS-PF: the Author Portal's page and author-copy requests. Each new one
  // becomes a follow-up for today and a note on the partner's card,
  // committed BEFORE the shop is told ("oros"); the page text also goes
  // to the partner's folder when the orOS disk is there. A taken request
  // whose answer is in CRM (pfOutcome) is closed with the reply.
  var pfLeft = {}, pfNoWrite = {};
  function pfDefReply(q) { return t(q && q.type === "copies" ? "pf.defCopies" : "pf.defBio"); }
  function pfWords() {
    return { bio: t("pf.actBio"), copies: t("pf.actCopies"), links: t("pf.links"), photo: t("pf.photo"), note: t("pf.note") };
  }
  function pfFupText(q, cust) {
    return q.type === "copies" ? t("pf.fupCopies", { q: q.qty || 0, t: q.title || ("#" + (q.pid || 0)) }) : t("pf.fupBio", { n: C.custName(cust) });
  }
  function pullProfile(shop, res) {
    var RS = window.OrosCrmRs, L = shopLinks();
    var fresh = res && res[0] && !L.statusCode(res[0]) ? RS.parsePfRequests(res[0].data) : null;
    var taken = res && res[1] && !L.statusCode(res[1]) ? RS.parsePfRequests(res[1].data) : null;
    if (!fresh && !taken) return Promise.resolve();   // Revenue Splitter before 1.18.0
    var marks = [], files = [];
    if (fresh) {
      var x = RS.pfImportPlan(data, shop.id, firstShop(), fresh), added = 0, today = todayYmd(), words = pfWords();
      x.plan.forEach(function (it) {
        if (it.have) return;
        putRow("fups", { id: it.ids.fup, cust: it.cust.id, d: today, text: C.cleanText(pfFupText(it.req, it.cust), 300) });
        putRow("acts", { id: it.ids.act, cust: it.cust.id, k: "note", at: it.req.at || Date.now(), who: it.req.ben,
                         text: C.cleanText(RS.pfActText(it.req, words), 2000, true) });
        if (it.req.type === "bio") files.push(it);
        added++;
      });
      if (added && !commit()) return Promise.resolve();   // nothing is marked: the next pull tries again
      if (added) showToast(t("pf.toast", { n: added }));
      x.plan.forEach(function (it) { marks.push({ id: it.req.id, state: "oros" }); });
      pfLeft[shop.id] = x.left;
    }
    if (taken) marks = marks.concat(RS.pfCloseList(data, shop.id, taken, pfDefReply));
    return pfFiles(files, shop).then(function () { return markProfile(shop, marks); });
  }
  // the page text of each new bio request as a text file in the partner's
  // folder (best effort: without the orOS disk the note and "See the
  // request" still have it)
  // RS-PF W2: the creator's photo → { blob, type } | { err } (never throws)
  function pfPhoto(shop, id) {
    var RS = window.OrosCrmRs, L = shopLinks(), r = RS && RS.reqPfPhoto ? RS.reqPfPhoto(id) : null;
    if (!L || !r) return Promise.resolve({ err: "none" });
    return Promise.resolve(L.call(shop.id, [r])).then(function (res) {
      var x = res && res[0];
      if (x && x.blob && /^image\/(jpeg|png|webp)$/.test(x.type)) return { blob: x.blob, type: x.type };
      return { err: x && (x.err === "photo-big" || x.err === "big") ? "big" : (x && x.err === "photo-type" ? "bad" : "none") };
    }, function (e) { return { err: e && e.code === "big" ? "big" : "none" }; });
  }
  var PHOTO_EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
  function pfSavePhoto(fs, cust, at, ph) {
    var dir = folderOf(cust), day = C.ymdOf ? C.ymdOf(at || Date.now()) : todayYmd();
    return Promise.resolve(fs.stat(dir)).catch(function () { return null; }).then(function (st) {
      return st ? null : Promise.resolve(fs.mkdir("/internal/CRM")).catch(function () {}).then(function () { return fs.mkdir(dir); });
    }).then(function () {
      return freePath(fs, dir, fileName({ name: t("pf.photoFile", { d: day }) }) + PHOTO_EXT[ph.type]);
    }).then(function (path) { return fs.write(path, ph.blob); });
  }
  function pfFiles(list, shop) {
    var fs = diskApi();
    if (!fs || !list.length) return Promise.resolve();
    return list.reduce(function (p, it) {
      return p.then(function () {
        var q = it.req, dir = folderOf(it.cust), day = C.ymdOf ? C.ymdOf(q.at || Date.now()) : todayYmd();
        var body = [t("pf.fupBio", { n: C.custName(it.cust) }), "", t("pf.new") + ":", q.bio || "", "", t("pf.was") + ":", q.was || ""];
        if (q.links && q.links.length) body.push("", t("pf.links"), q.links.join("\n"));
        if (q.note) body.push("", t("pf.note") + " " + q.note);
        return Promise.resolve(fs.stat(dir)).catch(function () { return null; }).then(function (st) {
          return st ? null : Promise.resolve(fs.mkdir("/internal/CRM")).catch(function () {}).then(function () { return fs.mkdir(dir); });
        }).then(function () {
          return freePath(fs, dir, fileName({ name: t("pf.bioFile", { d: day }) }));
        }).then(function (path) {
          return fs.write(path, new Blob([body.join("\n") + "\n"], { type: "text/plain" }));
        }).then(function () {
          // the photo too, when it came and can be read (best effort)
          if (!q.photo || !shop) return;
          return pfPhoto(shop, q.id).then(function (ph) { if (ph.blob) return pfSavePhoto(fs, it.cust, q.at, ph); });
        });
      }).catch(function () {});
    }, Promise.resolve());
  }
  function markProfile(shop, marks) {
    var RS = window.OrosCrmRs, L = shopLinks();
    if (!marks.length || pfNoWrite[shop.id]) return Promise.resolve();
    var chunks = [];
    for (var i = 0; i < marks.length; i += 10) chunks.push(marks.slice(i, i + 10));
    return chunks.reduce(function (p, ch) {
      return p.then(function (go) {
        if (!go) return false;
        return Promise.resolve(L.call(shop.id, ch.map(function (m) { return RS.reqPfMark(m.id, m.state, m.reply); }))).then(function (res) {
          // 409: already closed on the site, 404: gone there (both: nothing more to send)
          if ((res || []).some(function (r) { return L.statusCode(r) === "auth"; })) {
            pfNoWrite[shop.id] = true;
            showToast(t("pf.noWrite", { shop: shop.name || shop.site }));
            return false;
          }
          return true;
        });
      });
    }, Promise.resolve(true));
  }
  function markRequests(shop, marks) {
    var RS = window.OrosCrmRs, L = shopLinks();
    if (!marks.length || rqNoWrite[shop.id]) return Promise.resolve();
    var chunks = [];
    for (var i = 0; i < marks.length; i += 10) chunks.push(marks.slice(i, i + 10));
    return chunks.reduce(function (p, ch) {
      return p.then(function (go) {
        if (!go) return false;
        return Promise.resolve(L.call(shop.id, ch.map(function (m) { return RS.reqMark(m[0], m[1]); }))).then(function (res) {
          if ((res || []).some(function (r) { return L.statusCode(r) === "auth"; })) {
            rqNoWrite[shop.id] = true;
            showToast(t("rq.noWrite", { shop: shop.name || shop.site }));
            return false;
          }
          return true;
        });
      });
    }, Promise.resolve(true));
  }
  // ----- Creator details from the Author Portal (CD-1, Revenue Splitter 1.31.0) -----
  // Each new request becomes a follow-up and a note on the partner's card
  // (hidden values masked), committed BEFORE the shop is told ("oros").
  // Nothing else changes until the person presses Apply in the follow-up:
  // the request is read again from the shop then, CRM keeps its part
  // (tax number and office on the customer, the rest in cd), and the
  // shell writes Contacts and Newsletter (shell.js orosCreatorDetails).
  // The answer is a CRM note (ids from the request), sent at once and
  // again on the next pull until the shop has it.
  var dtLeft = {}, dtNoWrite = {};
  function dtLabel(k) { return t("dtf." + k); }
  function dtWords() { return { head: t("dt.head"), cleared: t("dt.cleared"), pay: t("dt.pay"), note: t("pf.note") }; }
  function pullDetails(shop, res) {
    var D = window.OrosCrmDetails, L = shopLinks();
    if (!D || !res || !res.length) return Promise.resolve();
    var fresh = res[0] && !L.statusCode(res[0]) ? D.parseDtRequests(res[0].data) : null;
    var taken = res[1] && !L.statusCode(res[1]) ? D.parseDtRequests(res[1].data) : null;
    if (!fresh && !taken) return Promise.resolve();   // Revenue Splitter before 1.31.0
    var marks = [];
    if (fresh) {
      var x = D.dtImportPlan(C, data, shop.id, firstShop(), fresh.reqs), added = 0, today = todayYmd();
      x.plan.forEach(function (it) {
        if (it.have) return;
        putRow("fups", { id: it.ids.fup, cust: it.cust.id, d: today, text: C.cleanText(t("dt.fup", { n: C.custName(it.cust) }), 300) });
        putRow("acts", { id: it.ids.act, cust: it.cust.id, k: "note", at: it.req.at || Date.now(), who: it.req.ben,
                         text: C.cleanText(D.actText(it.req, dtWords(), dtLabel, dtValue), 2000, true) });
        added++;
      });
      if (added && !commit()) return Promise.resolve();   // nothing is marked: the next pull tries again
      if (added) showToast(t("dt.toast", { n: added }));
      x.plan.forEach(function (it) { marks.push({ id: it.req.id, state: "oros" }); });
      dtLeft[shop.id] = x.left;
    }
    if (taken) marks = marks.concat(D.dtCloseList(C, data, shop.id, taken.reqs));
    return markDetails(shop, marks);
  }
  function markDetails(shop, marks) {
    var D = window.OrosCrmDetails, L = shopLinks();
    if (!D || !L || !marks.length || dtNoWrite[shop.id]) return Promise.resolve();
    var chunks = [];
    for (var i = 0; i < marks.length; i += 10) chunks.push(marks.slice(i, i + 10));
    return chunks.reduce(function (p, ch) {
      return p.then(function (go) {
        if (!go) return false;
        return Promise.resolve(L.call(shop.id, ch.map(function (m) { return D.reqDtMark(m.id, m.state, m.reply); }))).then(function (res) {
          // 409: already closed on the site, 404: gone there (both: nothing more to send)
          if ((res || []).some(function (r) { return L.statusCode(r) === "auth"; })) {
            dtNoWrite[shop.id] = true;
            showToast(t("dt.noWrite", { shop: shop.name || shop.site }));
            return false;
          }
          return true;
        });
      });
    }, Promise.resolve(true));
  }
  function dtAnswered(fupId) {
    var ids = window.OrosCrmDetails.dtIdsOf(fupId);
    return !ids || !!(C.byId(data.acts, ids.done) || C.byId(data.acts, ids.decl));
  }
  function dtShell() {
    try { var p = window.parent; return p && p !== window && p.orosCreatorDetails && typeof p.orosCreatorDetails.apply === "function" ? p.orosCreatorDetails : null; }
    catch (e) { return null; }
  }
  // the contact a partner IS (its first linked person), or ""
  function dtContactOf(c) {
    var p = (c && c.people || []).filter(function (x) { return x && x.c; })[0];
    return p ? p.c : "";
  }
  function dtNewContactId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  // Newsletter's lists, read only (oros-newsletter-data)
  function nlLists() {
    try {
      var d = JSON.parse(localStorage.getItem("oros-newsletter-data") || "null");
      return (d && Array.isArray(d.lists) ? d.lists : []).filter(function (l) {
        return l && !l.del && typeof l.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(l.id) && typeof l.name === "string";
      }).map(function (l) { return { id: l.id, name: l.name.slice(0, 60) }; });
    } catch (e) { return []; }
  }
  // what orOS holds now, in the portal's fields (the contact through the shell, read only)
  function dtNow(c) {
    var D = window.OrosCrmDetails, sh = dtShell(), id = dtContactOf(c), ct = null;
    if (sh && id && typeof sh.contacts === "function") { try { ct = sh.contacts([id])[id] || null; } catch (e) { ct = null; } }
    var it = D.prefillItem(C, data, c, ct, "x");
    return it ? it.fields : {};
  }
  function dtValue(k, v) {
    if (k === "pay_method" && v) return t("dt.pm." + v);
    if (k === "newsletter" && v) return t("dt.nl." + v);
    return v;
  }
  // a value shown masked until the person taps «Show» (secrets only)
  function dtCell(k, v, meta, reveal) {
    var D = window.OrosCrmDetails;
    if (v === undefined || v === "") return el("span", "hint", v === "" ? t("dt.cleared") : t("dt.empty"));
    var sp = el("span", "", D.isSecret(k, meta) ? D.mask(v, k) : dtValue(k, v));
    if (D.isSecret(k, meta)) reveal.push(function (on) { sp.textContent = on ? dtValue(k, v) : D.mask(v, k); });
    return sp;
  }
  function dtResult(r) {
    var out = [t("dt.res.crm")];
    if (!r) out.push(t("dt.noShell"));
    else {
      if (r.ct !== "none") out.push(t("dt.res.ct." + r.ct));
      if (r.nl !== "none") out.push(t("dt.res.nl." + r.nl));
    }
    return out;
  }
  function dtReview(fupId) {
    var D = window.OrosCrmDetails, L = shopLinks(), ids = D && D.dtIdsOf(fupId), f = C.byId(data.fups, fupId);
    if (!D || !L || !ids || !f) return;
    var cust = C.byId(data.cust, f.cust);
    var dlg = makeDialog("crm-dt", true);
    dlg.appendChild(el("h2", "dlg-title", t("dt.dlgT")));
    if (cust) dlg.appendChild(el("p", "hint", C.custName(cust)));
    var body = el("div", "");
    body.appendChild(el("p", "hint", t("dt.loading")));
    dlg.appendChild(body);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dt.later"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    var found = null, foundShop = null, meta = {};
    rsShops().reduce(function (p, shop) {
      return p.then(function () {
        if (found) return;
        return hasRsKey(shop).then(function (k) {
          if (!k) return;
          return Promise.resolve(L.call(shop.id, [D.REQ_DT_OROS])).then(function (res) {
            var got = res && res[0] && !L.statusCode(res[0]) ? D.parseDtRequests(res[0].data) : null;
            (got ? got.reqs : []).some(function (q) {
              if (D.dtIds(shop.id, q.id).fup === fupId) { found = q; foundShop = shop; meta = got.meta; return true; }
              return false;
            });
          });
        });
      }).catch(function () {});
    }, Promise.resolve()).then(function () { if (dlg.isConnected) show(); });
    function show() {
      body.innerHTML = "";
      if (!found || !cust) { body.appendChild(el("p", "hint late", t("dt.gone"))); return; }
      var now = dtNow(cust), reveal = [], shownOn = false, parts = D.split(found.fields);
      var groups = {};
      D.FIELDS.forEach(function (fd) {
        if (!Object.prototype.hasOwnProperty.call(found.fields, fd.k)) return;
        (groups[fd.g] = groups[fd.g] || []).push(fd);
      });
      ["who", "addr", "phone", "tax", "pay", "reg", "social", "nl"].forEach(function (g) {
        if (!groups[g]) return;
        body.appendChild(el("h3", "dlg-lbl", t("dt.grp." + g)));
        groups[g].forEach(function (fd) {
          var r = el("div", "person"), m = el("div", "row-main");
          m.appendChild(el("div", "row-title", dtLabel(fd.k)));
          var sub = el("div", "row-sub");
          sub.appendChild(el("span", "", t("dt.colNow") + ": "));
          sub.appendChild(dtCell(fd.k, now[fd.k], meta, reveal));
          sub.appendChild(el("span", "", " → " + t("dt.colNew") + ": "));
          sub.appendChild(dtCell(fd.k, found.fields[fd.k], meta, reveal));
          m.appendChild(sub);
          r.appendChild(m);
          body.appendChild(r);
        });
      });
      if (Object.keys(parts.ct).length) body.appendChild(el("p", "hint", t("dt.to.ct")));
      if (Object.keys(parts.crm).length) body.appendChild(el("p", "hint", t("dt.to.crm")));
      if (parts.nl) body.appendChild(el("p", "hint", t("dt.to.nl")));
      if (reveal.length) {
        var tg = button(t("dt.show"), "", function () {
          shownOn = !shownOn;
          reveal.forEach(function (fn) { fn(shownOn); });
          tg.textContent = t(shownOn ? "dt.hide" : "dt.show");
        });
        body.appendChild(tg);
      }
      var listSel = null, lists = parts.nl === "yes" ? nlLists() : [];
      if (lists.length > 1) {
        var cs = data.cset || {}, opts = [["", t("dt.nlPick")]].concat(lists.map(function (l) { return [l.id, l.name]; }));
        listSel = field(body, t("dt.nlList"), selectEl(opts, lists.some(function (l) { return l.id === cs.nl; }) ? cs.nl : ""));
      }
      if (found.note) body.appendChild(el("p", "hint", t("pf.note") + " " + found.note));
      if (!dtShell() && (Object.keys(parts.ct).length || parts.nl)) body.appendChild(el("p", "hint late", t("dt.noShell")));
      var reply = field(body, t("dt.reply"), area(t("dt.defApply"), 500));
      reply.rows = 3;
      body.appendChild(el("p", "hint", t("dt.hint")));
      acts.innerHTML = "";
      acts.appendChild(button(t("dt.later"), "", function () { dlg.close(); }));
      acts.appendChild(button(t("dt.decline"), "", function () {
        var r = D.reply(reply.value === t("dt.defApply") ? "" : reply.value);
        dlg.close();
        dtAnswer(foundShop, found, ids, f, false, r, []);
      }));
      acts.appendChild(button(t("dt.apply"), "primary", function () {
        var list = listSel ? listSel.value : "";
        dlg.close();
        dtApply(foundShop, found, ids, f, cust, D.reply(reply.value), list);
      }));
    }
  }
  function dtApply(shop, q, ids, f, cust, rp, list) {
    var D = window.OrosCrmDetails, parts = D.split(q.fields), sh = dtShell();
    var cur = C.byId(data.cust, cust.id);
    if (!cur) return;
    // the contact the details go to: the linked one, else a new one linked now
    var ctId = dtContactOf(cur), create = null, next = JSON.parse(JSON.stringify(cur));
    if (sh && Object.keys(parts.ct).length && !ctId && (next.people || []).length < 20) {
      ctId = dtNewContactId();
      var w = C.custName(cur).split(/\s+/);
      create = { given: q.fields.first_name || (w.length > 1 ? w.slice(0, -1).join(" ") : w[0]), family: q.fields.last_name || (w.length > 1 ? w[w.length - 1] : "") };
      next.people = (next.people || []).concat([{ c: ctId, n: C.cleanText([create.given, create.family].join(" "), 80) || C.custName(cur).slice(0, 80) }]);
    }
    var cp = D.crmPatch(C, data, next, q.fields);
    if (cp.cust) next = cp.cust;
    if (JSON.stringify(next) !== JSON.stringify(cur)) putRow("cust", next);
    if (cp.cd) putRow("cd", cp.cd);
    if (list && list !== ((data.cset || {}).nl || "")) {
      data.cset = C.normCset(Object.assign({}, data.cset || {}, { m: stamp(data.cset || null), nl: list })) || data.cset;
    }
    if (!commit()) return;
    var r = null;
    if (sh && (Object.keys(parts.ct).length || parts.nl)) {
      try {
        r = sh.apply({ contact: ctId, create: create, fields: q.fields, email: cur.email || "", name: C.custName(cur),
                       list: list || ((data.cset || {}).nl || ""), now: Date.now() });
      } catch (e) { r = { ct: "err", nl: parts.nl ? "err" : "none" }; }
    }
    dtAnswer(shop, q, ids, f, true, rp, dtResult(r));
  }
  function dtAnswer(shop, q, ids, f, ok, rp, lines) {
    var head = t(ok ? "dt.ansDone" : "dt.ansDecl");
    putRow("acts", { id: ok ? ids.done : ids.decl, cust: f.cust, k: "note", at: Date.now(),
                     text: C.cleanText(head + "\n" + rp + (lines.length ? "\n\n" + lines.join("\n") : ""), 2000, true) });
    var fu = C.byId(data.fups, f.id);
    if (fu && !fu.done) putRow("fups", Object.assign({}, fu, { done: todayYmd() }));
    if (!commit()) return;
    if (lines.length) showToast(lines.join(" · "));
    markDetails(shop, [{ id: q.id, state: ok ? "applied" : "declined", reply: rp }]).catch(function () {});
  }
  // the partner card: what CRM keeps from the portal (hidden values masked)
  function renderCd(pane, c) {
    var D = window.OrosCrmDetails;
    if (!D) return;
    var cd = C.cdOf(data, c), vals = {};
    Object.keys(cd).forEach(function (k) { vals[k] = cd[k]; });
    if (!Object.keys(vals).length) return;
    if (c.afm) vals.afm = c.afm;
    if (c.doy) vals.doy = c.doy;
    var s = el("div", "sec"), h = secHead(t("dt.cdSec")), reveal = [], on = false;
    s.appendChild(h);
    D.FIELDS.forEach(function (fd) {
      if (!vals[fd.k]) return;
      var r = el("div", "person"), m = el("div", "row-main");
      m.appendChild(el("div", "row-sub", dtLabel(fd.k)));
      var v = el("div", "row-title");
      v.appendChild(dtCell(fd.k, vals[fd.k], null, reveal));
      m.appendChild(v);
      r.appendChild(m);
      s.appendChild(r);
    });
    if (reveal.length) {
      h.appendChild(el("span", "spacer"));
      var b = el("button", "link-btn", t("dt.show"));
      b.type = "button";
      b.addEventListener("click", function () {
        on = !on;
        reveal.forEach(function (fn) { fn(on); });
        b.textContent = t(on ? "dt.hide" : "dt.show");
      });
      h.appendChild(b);
    }
    pane.appendChild(s);
  }
  // Prefill (POST /rs/details): what orOS knows of each linked creator.
  // Only on the person's yes; the check (dry_run) saves nothing.
  function dtPrefillItems(shop) {
    var D = window.OrosCrmDetails, sh = dtShell(), P = window.OrosCrmProd, all = shops().map(function (a) { return a.id; });
    var rows = [], ctIds = [];
    (data.rsl || []).forEach(function (r) {
      var c = C.byId(data.cust, r.id);
      if (!c || !r.n || !r.n.length) return;
      var a = P && P.rsShopOf ? P.rsShopOf(r, all, firstShop()) : (r.a || firstShop());
      if (a !== shop.id) return;
      var id = dtContactOf(c);
      if (id) ctIds.push(id);
      rows.push({ c: c, ben: r.n[0], ct: id });
    });
    var cts = {};
    if (sh && typeof sh.contacts === "function" && ctIds.length) { try { cts = sh.contacts(ctIds) || {}; } catch (e) { cts = {}; } }
    var items = [], seen = {};
    rows.forEach(function (x) {
      if (seen[x.ben]) return;
      var it = D.prefillItem(C, data, x.c, x.ct ? cts[x.ct] || null : null, x.ben);
      if (it) { seen[x.ben] = 1; items.push(it); }
    });
    return items;
  }
  function dtPrefill(shop, dry, over) {
    var D = window.OrosCrmDetails, L = shopLinks(), items = dtPrefillItems(shop);
    if (!D || !L || !items.length) return Promise.resolve({ n: 0 });
    // The prefill goes alone in its call (the relay takes it only so);
    // a check also reads which creators already have details there.
    var have = dry ? Promise.resolve(L.call(shop.id, [D.REQ_DT_ALL])).then(function (res) {
      var r = res && res[0];
      return L.statusCode(r) ? null : D.parseDetails(r.data);
    }, function () { return null; }) : Promise.resolve(null);
    return Promise.resolve(L.call(shop.id, [D.reqPrefill(items, over, dry)])).then(function (res) {
      var r = res && res[0], code = L.statusCode(r);
      if (code) return { err: code === "notfound" ? "old" : code };
      return have.then(function (h) { return { n: items.length, items: items, got: D.parsePrefill(r.data), have: h }; });
    }, function () { return { err: "other" }; });
  }
  function dtPrefillBlock(dlg, getShop) {
    var D = window.OrosCrmDetails;
    if (!D) return;
    dlg.appendChild(el("h3", "dlg-lbl", t("dt.preT")));
    dlg.appendChild(el("p", "hint", t("dt.preHint")));
    var over = el("input");
    over.type = "checkbox";
    var lb = el("label", "check-row");
    lb.appendChild(over);
    lb.appendChild(el("span", "", t("dt.preOver")));
    dlg.appendChild(lb);
    var out = el("div", "");
    dlg.appendChild(out);
    function say(text, late) { out.innerHTML = ""; out.appendChild(el("p", "hint" + (late ? " late" : ""), text)); }
    function add(text) { out.appendChild(el("p", "hint", text)); }
    function names(got, f) { return got.items.filter(f).map(function (x) { return x.ben; }).slice(0, 20).join(", "); }
    function report(r) {
      var g = r.got;
      if (!g) return String(r.n);
      return t("dt.preRes", { ok: g.n.ok, n: g.n.items || r.n, set: g.n.set, skip: g.n.skipped });
    }
    function extras(r) {
      var g = r.got;
      if (r.have) {
        var hv = 0;
        r.items.forEach(function (x) { if (r.have[x.ben] && r.have[x.ben].keys.length) hv++; });
        add(t("dt.preHave", { have: hv, n: r.n }));
      }
      if (!g) return;
      if (g.n.bad) add(t("dt.preBad", { names: names(g, function (x) { return x.bad.length; }) }));
      if (g.n.unknown) add(t("dt.preUnk", { names: names(g, function (x) { return x.unknown; }) }));
      if (g.n.key) add(t("dt.preKey", { names: names(g, function (x) { return x.key; }) }));
    }
    var row = el("div", "dlg-actions"), busy = false;
    function run(dry) {
      if (busy) return;
      var shop = getShop(), name = shop.name || shop.site, n = dtPrefillItems(shop).length;
      if (!n) { say(t("dt.preNone")); return; }
      function go() {
        busy = true;
        say(t("dt.preN", { n: n }));
        dtPrefill(shop, dry, over.checked).then(function (r) {
          busy = false;
          if (r.err) { say(t(r.err === "old" ? "dt.preOld" : "dt.preErr", { shop: name }), true); return; }
          say(t(dry ? "dt.preDry" : "dt.preDone", { shop: name, r: report(r) }));
          extras(r);
        });
      }
      if (dry) go(); else confirmDialog(t("dt.preAsk", { n: n, shop: name }), t("dt.preSend"), false, go);
    }
    row.appendChild(button(t("dt.preCheck"), "", function () { run(true); }));
    row.appendChild(button(t("dt.preSend"), "", function () { run(false); }));
    dlg.appendChild(row);
  }
  // ----- Production stage in the Author Portal (RS-PROD, Revenue Splitter 1.18.0) -----
  // The chosen cards of a Kanban board (Settings: cset.pb board name,
  // cset.pm column → phase over the built-in map, cset.pc the cards), with
  // their phase, the release day from Publishing and the note for the
  // creator (crm/prod.js). The whole list goes to every shop with a
  // contracts key and linked partners when it differs from the one this
  // device sent last (on boot, every ten minutes, a few seconds after the
  // board, Publishing or the choice changes), and by "Send now".
  var KANBAN_KEY = "oros-kanban-data", PD_SENT_KEY = "oros-crm-prod-sent", PD_WAIT = 4000;
  var pdTimer = null, pdLast = {}, pdErr = {};
  function kanbanData() { return readForeign(KANBAN_KEY, function (raw) { return JSON.parse(raw); }); }
  function pdSent() { try { var j = JSON.parse(localStorage.getItem(PD_SENT_KEY) || "{}"); return j && typeof j === "object" ? j : {}; } catch (e) { return {}; } }
  function pdSaveSent(shopId, json) {
    var all = pdSent();
    all[shopId] = json;
    try { localStorage.setItem(PD_SENT_KEY, JSON.stringify(all)); } catch (e) {}
  }
  function pdPlan(shop) {
    var P = window.OrosCrmProd, cs = data.cset || {};
    var pub = null;
    try { pub = JSON.parse(localStorage.getItem(PUB_KEY) || "null"); } catch (e) { pub = null; }
    return P.plan({ kanban: kanbanData(), crm: data, publish: pub, board: cs.pb || "", map: cs.pm || null, chosen: cs.pc || [],
                    shopId: shop ? shop.id : "", firstShopId: firstShop(), shopIds: shops().map(function (a) { return a.id; }), today: todayYmd() });
  }
  function pushProd(shop) {
    var P = window.OrosCrmProd, L = shopLinks();
    if (!P || !L) return Promise.reject(rsErr("other"));
    var x = pdPlan(shop), sent = P.sentKey(x.body);
    return Promise.resolve(L.call(shop.id, [P.req(x.body)])).then(function (res) {
      var r = res && res[0], code = L.statusCode(r);
      // AP-FLOW: a shop before Revenue Splitter 1.21.0 answers 400 to v 2
      if (code && x.body.v === 2 && r && r.status === 400) throw rsErr("old2");
      if (code) throw rsErr(code === "notfound" ? "old" : code);
      var got = P.parseSaved(r.data);
      if (!got) throw rsErr("old");
      var out = { saved: got.saved, skipped: got.skipped, n: x.body.works.length, at: Date.now() };
      pdLast[shop.id] = out;
      delete pdErr[shop.id];
      pdSaveSent(shop.id, sent);
      return out;
    }).catch(function (e) {
      pdErr[shop.id] = (e && e.code) || "other";
      throw e;
    });
  }
  // on its own: only with a board set, a contracts key, and a list that
  // differs from the last one this device sent there
  function prodChanged(now) {
    if (!window.OrosCrmProd || !shopLinks() || !((data.cset && data.cset.pb) || window.OrosCrmProd.stepBoards(kanbanData()).length)) return;
    clearTimeout(pdTimer);
    pdTimer = setTimeout(function () {
      var sent = pdSent();
      rsShops().reduce(function (p, shop) {
        return p.then(function () {
          if (sent[shop.id] === window.OrosCrmProd.sentKey(pdPlan(shop).body)) return false;
          return hasRsKey(shop);
        }).then(function (k) {
          if (!k) return;
          return pushProd(shop).then(function (r) {
            if (r.skipped.length) showToast(t("pd.autoSkip", { shop: shop.name || shop.site, n: r.skipped.length }));
          }, function (e) {
            if (!(e && (e.code === "offline" || e.code === "old" || e.code === "old2"))) showToast(t("pd.autoFail", { shop: shop.name || shop.site }));
          });
        });
      }, Promise.resolve()).catch(function () {});
    }, now ? 0 : PD_WAIT);
  }
  function pdSaveSet(patch) {
    var cur = data.cset || {}, next = C.normCset(Object.assign({}, cur, patch, { m: 1 }));
    var was = C.normCset(Object.assign({}, cur, { m: 1 }));
    if (was && JSON.stringify(next) === JSON.stringify(was)) return;
    next.m = stamp(data.cset || null);
    data.cset = next;
    commit();
    prodChanged();
  }
  function prodDialog() {
    var P = window.OrosCrmProd;
    if (!P) return;
    var dlg = makeDialog("crm-prod", true);
    dlg.appendChild(el("h2", "dlg-title", t("pd.title")));
    dlg.appendChild(el("p", "hint", t("pd.hint")));
    var kb = kanbanData(), boards = (kb && Array.isArray(kb.boards) ? kb.boards : []).filter(function (b) { return b && !b.archived && !/^tpl-/.test(b.id || ""); });
    var cs = data.cset || {};
    var opts = [["", t("pd.off")]].concat(boards.map(function (b) { return [String(b.name || ""), String(b.name || "").slice(0, 60)]; }));
    if (cs.pb && !boards.some(function (b) { return b.name === cs.pb; })) opts.push([cs.pb, cs.pb]);
    var boardSel = field(dlg, t("pd.board"), selectEl(opts, cs.pb || ""));
    var body = el("div", "");
    dlg.appendChild(body);
    var send = null;
    function shopOf() { return rsShops()[0] || shops()[0] || null; }
    function draw() {
      body.innerHTML = "";
      cs = data.cset || {};
      var v2 = P.stepBoards(kanbanData());
      boardSel.hidden = v2.length > 0;
      if (boardSel.previousElementSibling) boardSel.previousElementSibling.hidden = v2.length > 0;
      if (v2.length) { drawV2(v2); return; }
      var board = P.boardByName(kanbanData(), cs.pb || "");
      if (!board) { body.appendChild(el("p", "hint", t(cs.pb ? "pd.noBoard" : "pd.offHint"))); if (send) send.disabled = true; return; }
      var phases = P.columnPhases(board, cs.pm || null), chosen = {};
      (cs.pc || []).forEach(function (id) { chosen[id] = 1; });
      var shop = shopOf(), x = shop ? pdPlan(shop) : null;
      body.appendChild(el("p", "hint", t("pd.n", { n: x ? x.body.works.length : 0, c: (cs.pc || []).length })));
      // the cards, column by column, with a tick each
      var list = el("div", "pd-list");
      (board.columns || []).forEach(function (col, ci) {
        var cards = Array.isArray(col && col.cards) ? col.cards : [];
        if (!cards.length) return;
        var ph = phases[ci] ? phases[ci].phase : 0;
        list.appendChild(el("h3", "dlg-lbl", String(col.name || "") + " · " + (ph ? t("pd.phase", { n: ph }) : t("pd.noPhase"))));
        cards.forEach(function (card) {
          if (!card || typeof card.id !== "string") return;
          var row = el("label", "check-row");
          var cb = el("input");
          cb.type = "checkbox";
          cb.checked = !!chosen[card.id];
          cb.disabled = !ph;
          cb.addEventListener("change", function () {
            var pc = (data.cset && data.cset.pc ? data.cset.pc : []).filter(function (id) { return id !== card.id; });
            if (cb.checked) pc.push(card.id);
            pdSaveSet({ pc: pc });
            draw();
          });
          row.appendChild(cb);
          row.appendChild(el("span", "", String(card.text || "").slice(0, 120)));
          list.appendChild(row);
        });
      });
      body.appendChild(list);
      if (x && x.left.length) {
        body.appendChild(el("p", "hint late", t("pd.left")));
        x.left.slice(0, 30).forEach(function (l) { body.appendChild(el("p", "hint late", (l.t || l.card) + " · " + t("pd.why." + l.why))); });
      }
      // the column → phase table
      var det = el("details", "");
      det.appendChild(el("summary", "", t("pd.map")));
      var seen = {};
      phases.forEach(function (c) {
        var k = P.fold(c.name);
        if (!k || seen[k]) return;
        seen[k] = 1;
        var sel = selectEl([["-1", t("pd.inherit")]].concat([1, 2, 3, 4, 5, 6, 7].map(function (n) { return [String(n), t("pd.phase", { n: n }) + " · " + t("pd.ph" + n)]; })),
                           String(c.own >= 1 ? c.own : -1));
        sel.addEventListener("change", function () {
          var pm = Object.assign({}, (data.cset && data.cset.pm) || {});
          var v = +sel.value, def = P.DEFAULT_MAP[k];
          if ((v === -1 && def === undefined) || v === def) delete pm[k];
          else pm[k] = v === -1 ? 0 : v;
          pdSaveSet({ pm: pm });
          draw();
        });
        field(det, c.name, sel);
      });
      body.appendChild(det);
      if (shop) {
        var last = pdLast[shop.id];
        if (pdErr[shop.id]) body.appendChild(el("p", "hint late", errText(shop)));
        else if (last) {
          body.appendChild(el("p", "hint", t("pd.done", { n: last.saved, time: new Date(last.at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false }) })));
          last.skipped.forEach(function (k) { body.appendChild(el("p", "hint late", k.id + " · " + k.why)); });
        }
      }
      if (send) { send.disabled = !shop || !x; send.textContent = t("pd.send", { n: x ? x.body.works.length : 0 }); }
    }
    function errText(shop) {
      var e = pdErr[shop.id];
      return e === "old" || e === "old2" ? t("pd." + e, { shop: shop.name || shop.site }) : rcErrText(e, shop);
    }
    // AP-FLOW: the steps and the ticks live in Kanban; here only what goes
    function drawV2(boards) {
      var shop = shopOf(), x = shop ? pdPlan(shop) : null;
      body.appendChild(el("p", "hint", t("pd.v2")));
      boards.forEach(function (b) {
        var fl = P.flowOf(b);
        body.appendChild(el("h3", "dlg-lbl", t("pd.v2steps", { board: String(b.name || "").slice(0, 60), n: fl.steps.length })));
        var ol = el("ol", "pd-steps");
        fl.steps.forEach(function (st) { ol.appendChild(el("li", "", st.name + (st.about ? " · " + st.about : ""))); });
        body.appendChild(ol);
      });
      if (x) {
        body.appendChild(el("p", "hint", t("pd.n", { n: x.body.works.length, c: Object.keys(x.at || {}).length })));
        var names = {};
        (kanbanData().boards || []).forEach(function (b) { (b.columns || []).forEach(function (c) { (c.cards || []).forEach(function (k) { if (k && k.id) names[k.id] = k.text; }); }); });
        Object.keys(x.at || {}).forEach(function (id) {
          var a = x.at[id];
          body.appendChild(el("p", "hint", t("pd.v2card", { card: String(names[id] || id).slice(0, 120), i: a.i, n: a.n, step: a.step })));
        });
        if (x.left.length) {
          body.appendChild(el("p", "hint late", t("pd.left")));
          x.left.slice(0, 30).forEach(function (l) { body.appendChild(el("p", "hint late", (l.t || l.card) + " · " + t("pd.why." + l.why))); });
        }
      }
      if (shop) {
        var last = pdLast[shop.id];
        if (pdErr[shop.id]) body.appendChild(el("p", "hint late", errText(shop)));
        else if (last) {
          body.appendChild(el("p", "hint", t("pd.done", { n: last.saved, time: new Date(last.at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false }) })));
          last.skipped.forEach(function (k) { body.appendChild(el("p", "hint late", k.id + " · " + k.why)); });
        }
      }
      if (send) { send.disabled = !shop || !x; send.textContent = t("pd.send", { n: x ? x.body.works.length : 0 }); }
    }
    boardSel.addEventListener("change", function () { pdSaveSet({ pb: boardSel.value }); draw(); });
    var acts = el("div", "dlg-actions"), busy = false;
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    send = button(t("pd.send", { n: 0 }), "primary", function () {
      var shop = shopOf();
      if (busy || !shop) return;
      busy = true;
      send.disabled = true;
      send.textContent = t("rc.sending");
      hasRsKey(shop).then(function (k) {
        if (!k) { pdErr[shop.id] = "rskey"; return; }
        return pushProd(shop).catch(function () {});
      }).then(function () { busy = false; if (dlg.isConnected) draw(); });
    });
    acts.appendChild(send);
    dlg.appendChild(acts);
    showDialog(dlg);
    draw();
  }
  // RS-PF: the answer the creator reads in the Author Portal. Kept as a
  // CRM note (ids from the follow-up's id), sent on the next pull.
  function pfAnswered(ids) { return !!(C.byId(data.acts, ids.done) || C.byId(data.acts, ids.decl)); }
  function pfAnswer(fupId) {
    var RS = window.OrosCrmRs, ids = RS && RS.pfIdsOf(fupId), f = C.byId(data.fups, fupId);
    if (!ids || !f || pfAnswered(ids)) return;
    var dlg = makeDialog("crm-pf-answer");
    dlg.appendChild(el("h2", "dlg-title", t("pf.dlgT")));
    dlg.appendChild(el("p", "hint", f.text));
    var st = seg([["done", t("pf.done")], ["declined", t("pf.declined")]], "done");
    dlg.appendChild(el("span", "dlg-lbl", t("pf.result")));
    dlg.appendChild(st);
    var reply = field(dlg, t("pf.reply"), area(t(ids.type === "copies" ? "pf.defCopies" : "pf.defBio"), 500));
    reply.rows = 4;
    dlg.appendChild(el("p", "hint", t("pf.dlgHint")));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("pf.later"), "", function () { dlg.close(); }));
    acts.appendChild(button(t("pf.send"), "primary", function () {
      var done = st.value() === "done", r = RS.pfReply(reply.value);
      dlg.close();
      var head = t(done ? "pf.ansDone" : "pf.ansDecl");
      putRow("acts", { id: done ? ids.done : ids.decl, cust: f.cust, k: "note", at: Date.now(),
                       text: C.cleanText(head + (r ? "\n" + r : ""), 2000, true) });
      if (commit()) render();
    }));
    dlg.appendChild(acts);
    // closed without Send: the follow-up is done, so "done" goes with the
    // default reply on the pull right after
    dlg.addEventListener("close", function () { setTimeout(function () { pullRequests(true); }, 500); });
    showDialog(dlg);
    reply.focus();
  }
  // RS-PF: the request itself, read from the shop (the whole page text,
  // the text on the page now, links, the copies asked for)
  function pfView(fupId) {
    var RS = window.OrosCrmRs, L = shopLinks();
    if (!RS || !L) return;
    var dlg = makeDialog("crm-pf-view", true);
    dlg.appendChild(el("h2", "dlg-title", t("pf.viewT")));
    var body = el("div", "");
    body.appendChild(el("p", "hint", t("pf.loading")));
    dlg.appendChild(body);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    function copyBtn(get) {
      return button(t("pf.copy"), "", function () {
        try { navigator.clipboard.writeText(get()).then(function () { showToast(t("pf.copied")); }, function () {}); } catch (e) {}
      });
    }
    function textBlock(label, value) {
      var a = field(body, label, area(value || "", 5000));
      a.readOnly = true;
      a.rows = 8;
      body.appendChild(copyBtn(function () { return a.value; }));
    }
    // the photo only ever as a blob URL in an <img> (JPEG, PNG, WebP by its bytes)
    var photoUrl = "";
    dlg.addEventListener("close", function () { if (photoUrl) { try { URL.revokeObjectURL(photoUrl); } catch (e) {} photoUrl = ""; } });
    function photoBlock(q) {
      var box = el("div", "");
      box.appendChild(el("p", "hint", t("pf.photo")));
      body.appendChild(box);
      if (!foundShop) return;
      pfPhoto(foundShop, q.id).then(function (ph) {
        if (!dlg.isConnected) return;
        if (!ph.blob) { box.appendChild(el("p", "hint late", t(ph.err === "big" ? "pf.photoBig" : ph.err === "bad" ? "pf.photoBad" : "pf.photoNone"))); return; }
        photoUrl = URL.createObjectURL(ph.blob);
        var img = el("img", "pf-photo");
        img.src = photoUrl;
        img.alt = t("pf.photoAlt");
        box.appendChild(img);
        var fs = diskApi(), f = foundFup && C.byId(data.fups, foundFup), cust = f && C.byId(data.cust, f.cust);
        if (fs && cust) {
          box.appendChild(button(t("pf.photoSave"), "", function () {
            pfSavePhoto(fs, cust, q.at, ph).then(function () { showToast(t("pf.photoSaved")); }, function () { showToast(t("pf.photoNone")); });
          }));
        }
      });
    }
    function show(q) {
      body.innerHTML = "";
      if (!q) { body.appendChild(el("p", "hint late", t("pf.gone"))); return; }
      if (q.ben) body.appendChild(el("p", "hint", q.ben + (q.at ? " · " + new Date(q.at).toLocaleDateString(LOCALE) : "")));
      if (q.type === "bio") {
        textBlock(t("pf.new"), q.bio);
        textBlock(t("pf.was"), q.was);
        if (q.links && q.links.length) {
          body.appendChild(el("span", "dlg-lbl", t("pf.links")));
          q.links.forEach(function (u) {
            var a = el("a", "", u);
            a.href = u;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            var p = el("p", "");
            p.appendChild(a);
            body.appendChild(p);
          });
        }
        if (q.photo) photoBlock(q);
      } else {
        body.appendChild(el("p", "", t("pf.actCopies", { q: q.qty || 0, t: q.title || ("#" + (q.pid || 0)) })));
      }
      if (q.note) body.appendChild(el("p", "hint", t("pf.note") + " " + q.note));
      if (q.state === "done" || q.state === "declined") body.appendChild(el("p", "hint", t("pf.closed." + q.state) + (q.reply ? ": " + q.reply : "")));
    }
    var found = null, foundShop = null, foundFup = fupId;
    rsShops().reduce(function (p, shop) {
      return p.then(function () {
        if (found) return;
        return hasRsKey(shop).then(function (k) {
          if (!k) return;
          return Promise.resolve(L.call(shop.id, [RS.REQ_PF_ALL])).then(function (res) {
            var list = res && res[0] && !L.statusCode(res[0]) ? RS.parsePfRequests(res[0].data) : null;
            (list || []).some(function (q) { if (RS.pfIds(shop.id, q).fup === fupId) { found = q; foundShop = shop; return true; } return false; });
          });
        });
      }).catch(function () {});
    }, Promise.resolve()).then(function () { if (dlg.isConnected) show(found); });
  }
  // Calendar's own labels, read only (oros-calendar-data), for Settings
  function calLabels() {
    try {
      var d = JSON.parse(localStorage.getItem("oros-calendar-data") || "null");
      return d && Array.isArray(d.labels) ? d.labels.filter(function (l) { return l && typeof l.id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(l.id) && typeof l.name === "string" && l.name.trim(); }) : [];
    } catch (e) { return []; }
  }
  // Kanban's boards on this device (names, not archived, not templates),
  // read only, for the contract-card board picker. Kanban finds the
  // board by name (asNew), so the name is what is kept.
  function kbBoards() {
    try {
      var d = JSON.parse(localStorage.getItem("oros-kanban-data") || "null"), seen = {}, out = [];
      (d && Array.isArray(d.boards) ? d.boards : []).forEach(function (b) {
        if (!b || b.archived || typeof b.id !== "string" || b.id.indexOf("tpl-") === 0 || typeof b.name !== "string") return;
        var n = b.name.trim().slice(0, 60);
        if (n && !seen[n]) { seen[n] = 1; out.push(n); }
      });
      return out;
    } catch (e) { return []; }
  }
  function ctrSettings(dlg) {
    dlg.appendChild(el("h3", "dlg-lbl", t("cx.set")));
    var cs = data.cset || {};
    var labels = calLabels();
    var opts = [["", t("cx.lbl.own")]].concat(labels.map(function (l) { return [l.id, l.name.slice(0, 40)]; }));
    if (cs.lbl && !labels.some(function (l) { return l.id === cs.lbl; })) opts.push([cs.lbl, cs.lbl]);
    var lbl = field(dlg, t("cx.lbl"), selectEl(opts, cs.lbl || ""));
    var boards = kbBoards();
    var kbOpts = [["", t("cx.kbPh")]].concat(boards.map(function (n) { return [n, n]; }));
    if (cs.kb && boards.indexOf(cs.kb) < 0) kbOpts.push([cs.kb, cs.kb]);   // a board this device has not seen yet
    var kb = field(dlg, t("cx.kb"), selectEl(kbOpts, cs.kb || ""));
    function save() {
      // the other settings in cset (Author Portal board, phases, cards,
      // Newsletter list) stay as they are
      var next = C.normCset(Object.assign({}, data.cset || {}, { m: 1, lbl: lbl.value, kb: kb.value }));
      if ((next.lbl || "") === (cs.lbl || "") && (next.kb || "") === (cs.kb || "")) return;
      next.m = stamp(data.cset || null);
      data.cset = next;
      cs = next;
      commit();
    }
    lbl.addEventListener("change", save);
    kb.addEventListener("change", save);
  }

  function whyText(w) { return w ? t("lk.why." + w) : ""; }
  function linkPicker(c) {
    var dlg = makeDialog("crm-link", true);
    dlg.appendChild(el("h2", "dlg-title", t("lk.title", { name: c.name })));
    dlg.appendChild(el("p", "hint", t("lk.hint")));
    var all = LK.forCust(data, c, linkCands());
    var q = field(dlg, t("lk.q"), inp("search", "", 80));
    var list = el("div", "sheet-list");
    dlg.appendChild(list);
    function draw() {
      list.innerHTML = "";
      var words = C.fold(q.value.trim()).split(/\s+/).filter(Boolean);
      var shown = all.filter(function (r) {
        var hay = C.fold([r.cand.name, r.cand.sub, r.cand.afm, r.cand.email, linkLabel(r.cand)].join(" "));
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      });
      if (!all.length) list.appendChild(el("p", "hint", t("lk.empty")));
      shown.slice(0, 100).forEach(function (r) {
        var b = button("", "sheet-btn", function () {
          dlg.close();
          if (setLink(c.id, r.cand.key)) undoToast(t("lk.done", { name: r.cand.name }), function () {
            setLink(r.owner ? r.owner.id : "", r.cand.key);
          });
        });
        var m = el("span", "row-main");
        m.appendChild(el("span", "row-title", r.cand.name));
        var bits = [linkLabel(r.cand), r.cand.sub || "", whyText(r.why), r.owner ? t("lk.owner", { name: r.owner.name }) : ""];
        m.appendChild(el("span", "row-sub", bits.filter(Boolean).join(" · ")));
        b.appendChild(m);
        list.appendChild(b);
      });
    }
    q.addEventListener("input", draw);
    draw();
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    q.focus();
  }

  function matchDialog() {
    var dlg = makeDialog("crm-match", true);
    dlg.appendChild(el("h2", "dlg-title", t("set.match")));
    dlg.appendChild(el("p", "hint", t("mt.hint")));
    var body = el("div", "");
    dlg.appendChild(body);
    function draw() {
      body.innerHTML = "";
      var r = LK.suggest(data, linkCands());
      if (!r.pairs.length && !r.loose.length) { body.appendChild(el("p", "hint", t("mt.none"))); return; }
      if (r.pairs.length) {
        var h = secHead(t("mt.pairs"));
        h.appendChild(el("span", "spacer"));
        var allB = el("button", "link-btn", t("mt.all", { n: r.pairs.length }));
        allB.type = "button";
        allB.addEventListener("click", function () {
          var n = 0;
          r.pairs.forEach(function (p) { if (setLink(p.cust.id, p.cand.key)) n++; });
          showToast(t("mt.linkedN", { n: n }));
          draw();
        });
        h.appendChild(allB);
        body.appendChild(h);
        r.pairs.forEach(function (p) {
          var row = el("div", "person");
          var m = el("div", "row-main");
          m.appendChild(el("div", "row-title", p.cand.name + " → " + p.cust.name));
          m.appendChild(el("div", "row-sub", [linkLabel(p.cand), whyText(p.why)].join(" · ")));
          row.appendChild(m);
          row.appendChild(button(t("lk.link"), "", function () { if (setLink(p.cust.id, p.cand.key)) draw(); }));
          body.appendChild(row);
        });
      }
      if (r.loose.length) {
        body.appendChild(secHead(t("mt.loose")));
        r.loose.slice(0, 200).forEach(function (cand) {
          var row = el("div", "person");
          var m = el("div", "row-main");
          m.appendChild(el("div", "row-title", cand.name));
          m.appendChild(el("div", "row-sub", [linkLabel(cand), cand.sub || "", cand.k === "wh" ? "" : t("role." + LK.KIND_ROLE[cand.k])].filter(Boolean).join(" · ")));
          row.appendChild(m);
          row.appendChild(button(t("mt.new"), "", function () {
            var now = Date.now();
            var nc = LK.newCust(cand, C.newId(now), now);
            if (data.cust.length >= C.LIMITS.cust) { showToast(t("toast.full")); return; }
            if (upsert("cust", nc.cust) && savePt([nc.pt])) { showToast(t("mt.added", { name: cand.name })); draw(); }
          }));
          body.appendChild(row);
        });
      }
    }
    draw();
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "primary", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ---------- 5. Customers list ----------
  function filtered() {
    var q = C.fold($("cust-q").value.trim());
    var words = q ? q.split(/\s+/) : [];
    var last = C.lastContactMap(data);
    var forgot = {};
    if (prefs.filter === "forgot") C.forgotten(data, Date.now()).forEach(function (c) { forgot[c.id] = 1; });
    var tagNames = {};
    data.tags.forEach(function (tg) { tagNames[tg.id] = tg.name; });
    var list = data.cust.filter(function (c) {
      if (prefs.filter === "lead" || prefs.filter === "active" || prefs.filter === "past") { if (c.st !== prefs.filter) return false; }
      else if (prefs.filter === "star") { if (!c.star) return false; }
      else if (prefs.filter === "forgot") { if (!forgot[c.id]) return false; }
      if (prefs.tag && (!c.tags || c.tags.indexOf(prefs.tag) < 0)) return false;
      if (prefs.role && !C.hasRole(data, c, prefs.role)) return false;
      if (!words.length) return true;
      var hay = C.fold([c.name, c.alias, c.afm, c.phone, c.email, c.job, c.addr, c.src, c.note, rolesText(c),
        (c.people || []).map(function (p) { return personView(p).name + " " + (p.role || ""); }).join(" "),
        (c.tags || []).map(function (id) { return tagNames[id] || ""; }).join(" ")].join(" "));
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    var nextFup = {}, openVal = {};
    data.fups.forEach(function (f) { if (!f.done && (!nextFup[f.cust] || f.d < nextFup[f.cust])) nextFup[f.cust] = f.d; });
    data.deals.forEach(function (d) { if (C.isOpen(d)) openVal[d.cust] = (openVal[d.cust] || 0) + d.val; });
    var byName = function (a, b) { return a.name.localeCompare(b.name, LOCALE) || (a.id < b.id ? -1 : 1); };
    list.sort(function (a, b) {
      if (prefs.sort === "last") return (last[b.id] || 0) - (last[a.id] || 0) || byName(a, b);
      if (prefs.sort === "next") {
        var x = nextFup[a.id] || "9999", y = nextFup[b.id] || "9999";
        return x < y ? -1 : (x > y ? 1 : byName(a, b));
      }
      if (prefs.sort === "value") return (openVal[b.id] || 0) - (openVal[a.id] || 0) || byName(a, b);
      return byName(a, b);
    });
    return { list: list, last: last, next: nextFup, val: openVal };
  }

  function renderFilters() {
    var box = $("cust-filter");
    box.innerHTML = "";
    ["all", "lead", "active", "past", "star", "forgot"].forEach(function (f) {
      var b = el("button", "chip" + (prefs.filter === f ? " on" : ""), t("f." + f));
      b.type = "button";
      b.setAttribute("aria-pressed", prefs.filter === f ? "true" : "false");
      b.addEventListener("click", function () { prefs.filter = f; savePrefs(); renderCustomers(); });
      box.appendChild(b);
    });
    // roles: shown once a record is more than a customer
    var used = {};
    data.cust.forEach(function (c) { if (hasRoles(c)) C.rolesOf(data, c).forEach(function (r) { used[r] = 1; }); });
    if (prefs.role && !used[prefs.role]) prefs.role = "";
    C.ROLES.forEach(function (r) {
      if (!used[r]) return;
      var b = el("button", "chip" + (prefs.role === r ? " on" : ""), t("fr." + r));
      b.type = "button";
      b.setAttribute("aria-pressed", prefs.role === r ? "true" : "false");
      b.addEventListener("click", function () { prefs.role = prefs.role === r ? "" : r; savePrefs(); renderCustomers(); });
      box.appendChild(b);
    });
    if (prefs.tag && !tagOf(prefs.tag)) prefs.tag = "";
    data.tags.slice().sort(function (a, b) { return a.name.localeCompare(b.name, LOCALE); }).forEach(function (tg) {
      var b = el("button", "chip" + (prefs.tag === tg.id ? " on" : ""));
      b.type = "button";
      var dot = el("span", "dot"); dot.style.background = COLORS[tg.col];
      b.appendChild(dot);
      b.appendChild(el("span", "", tg.name));
      b.setAttribute("aria-pressed", prefs.tag === tg.id ? "true" : "false");
      b.addEventListener("click", function () { prefs.tag = prefs.tag === tg.id ? "" : tg.id; savePrefs(); renderCustomers(); });
      box.appendChild(b);
    });
  }

  function renderCustomers() {
    var view = $("view-cust");
    if (prefs.sel && !C.byId(data.cust, prefs.sel)) prefs.sel = "";
    view.classList.toggle("has-sel", !!prefs.sel);
    var box = $("cust-list");
    box.innerHTML = "";
    if (!data.cust.length) {
      $("cust-list-pane").querySelector(".list-tools").hidden = true;
      $("cust-filter").hidden = true;
      var e = el("div", "empty");
      e.appendChild(el("p", "", t("empty.first")));
      e.appendChild(txtBtn("plus", t("empty.first.btn"), function () { custEditor(null); }, "primary"));
      box.appendChild(e);
      renderDetail();
      return;
    }
    $("cust-list-pane").querySelector(".list-tools").hidden = false;
    $("cust-filter").hidden = false;
    renderFilters();
    var r = filtered();
    if (!r.list.length) box.appendChild(el("div", "empty", t("empty.list")));
    r.list.slice(0, LIST_CAP).forEach(function (c) {
      var b = el("button", "row" + (c.id === prefs.sel ? " sel" : ""));
      b.type = "button";
      var av = el("span", "avatar", initials(c.name));
      var col = custColor(c);
      if (col) { av.style.background = col; av.style.color = "#14120d"; }
      b.appendChild(av);
      var main = el("span", "row-main");
      var title = el("span", "row-title");
      if (c.star) title.appendChild(el("span", "star", "★ "));
      title.appendChild(document.createTextNode(c.name));
      main.appendChild(title);
      var sub = el("span", "row-sub");
      sub.appendChild(el("span", "st-" + c.st, t("st." + c.st)));
      if (hasRoles(c)) sub.appendChild(document.createTextNode(" · " + rolesText(c)));
      sub.appendChild(document.createTextNode(" · " + lastLine(r.last[c.id])));
      if (r.next[c.id]) {
        var late = r.next[c.id] < todayYmd(), today = r.next[c.id] === todayYmd();
        sub.appendChild(document.createTextNode(" · "));
        sub.appendChild(el("span", late ? "late" : (today ? "due-today" : ""), t("next", { d: relDay(r.next[c.id]) })));
      }
      main.appendChild(sub);
      b.appendChild(main);
      if (r.val[c.id]) {
        var side = el("span", "row-side");
        side.appendChild(el("b", "", money(r.val[c.id])));
        b.appendChild(side);
      }
      b.addEventListener("click", function () { selectCust(c.id); });
      box.appendChild(b);
    });
    if (r.list.length > LIST_CAP) box.appendChild(el("div", "more-n", t("more", { n: r.list.length - LIST_CAP })));
    renderDetail();
  }

  function selectCust(id) {
    prefs.sel = id;
    savePrefs();
    if (prefs.tab !== "cust") { setTab("cust"); return; }
    renderCustomers();
    var d = $("cust-detail");
    if (d) d.scrollTop = 0;
  }

  // ---------- 6. Customer page ----------
  // "Send to an app" (shell send/, BR-SEND): the customer's card as
  // text (facts, people, notes); a prefill for the other app.
  function sendApi() {
    try { return window.parent !== window && window.parent.orosSend ? window.parent.orosSend : null; }
    catch (e) { return null; }
  }
  function custText(c) {
    var L = [c.name];
    var sub = [t("kind." + c.kind), hasRoles(c) ? rolesText(c) : "", c.alias || ""].filter(Boolean).join(" · ");
    if (sub) L.push(sub);
    [["afm", c.afm], ["doy", c.doy], ["job", c.job], ["addr", c.addr], ["country", c.country],
     ["phone", c.phone], ["email", c.email], ["web", c.web]].forEach(function (f) {
      if (f[1]) L.push(t("fact." + f[0]) + ": " + f[1]);
    });
    var ppl = (c.people || []).map(function (p) {
      var v = personView(p);
      return "- " + [v.name + (p.role ? " (" + p.role + ")" : ""), v.phone, v.email].filter(Boolean).join(" · ");
    });
    if (ppl.length) L.push("", t("sec.people"), ppl.join("\n"));
    if (c.note) L.push("", t("sec.notes"), c.note);
    return L.join("\n");
  }
  function sendCustomer(c) {
    var api = sendApi();
    if (!api || !c) return;
    api.open({ kind: "text", data: { title: c.name, text: custText(c) } });
  }

  function renderDetail() {
    var box = $("cust-detail");
    box.innerHTML = "";
    var c = prefs.sel ? C.byId(data.cust, prefs.sel) : null;
    if (!c) {
      if (data.cust.length) box.appendChild(el("div", "empty", t("empty.pick")));
      return;
    }
    var back = txtBtn("back", t("btn.back"), function () { prefs.sel = ""; savePrefs(); renderCustomers(); }, "back-btn");
    box.appendChild(back);

    // head
    var head = el("div", "c-head");
    var av = el("span", "avatar", initials(c.name));
    var col = custColor(c);
    if (col) { av.style.background = col; av.style.color = "#14120d"; }
    head.appendChild(av);
    var hm = el("div", "row-main");
    hm.appendChild(el("h2", "c-name", c.name));
    var sub = el("div", "c-sub");
    sub.appendChild(el("span", "st-badge st-" + c.st, t("st." + c.st)));
    sub.appendChild(document.createTextNode(" " + [t("kind." + c.kind), hasRoles(c) ? rolesText(c) : "", c.alias || ""].filter(Boolean).join(" · ")));
    hm.appendChild(sub);
    head.appendChild(hm);
    var starB = iconBtn(c.star ? "starOn" : "star", t("aria.star"), function () {
      var r = Object.assign({}, c);
      if (r.star) delete r.star; else r.star = 1;
      upsert("cust", r);
    }, "mini" + (c.star ? " on star" : ""));
    starB.setAttribute("aria-pressed", c.star ? "true" : "false");
    head.appendChild(starB);
    head.appendChild(iconBtn("edit", t("aria.edit"), function () { custEditor(c); }, "mini"));
    box.appendChild(head);

    // quick actions
    var acts = el("div", "c-actions");
    if (c.phone) {
      var call = el("a", "txt-btn");
      call.href = telHref(c.phone);
      call.innerHTML = UI.call;
      call.appendChild(el("span", "", t("act.call")));
      acts.appendChild(call);
    }
    if (c.email) acts.appendChild(txtBtn("mail", t("act.mail"), function () { writeEmail(c.email, c.name); }));
    if (c.addr) acts.appendChild(txtBtn("map", t("act.map"), function () { openMap([c.addr, c.country].filter(Boolean).join(", "), c.name); }));
    acts.appendChild(txtBtn("log", t("act.log"), function () { logEditor(null, c.id); }, "primary"));
    acts.appendChild(txtBtn("clock", t("act.fup"), function () { fupEditor(null, c.id); }));
    acts.appendChild(txtBtn("deal", t("act.deal"), function () { dealEditor(null, c.id); }));
    if (canInvoice()) acts.appendChild(txtBtn("doc", t("act.inv"), function () { newInvoice(c, null); }));
    if (canQuote()) acts.appendChild(txtBtn("doc", t("act.quote"), function () { newQuote(c, null); }));
    if (c.email || c.phone || c.web) acts.appendChild(txtBtn("", t("en.one"), function () { enrichOpen([c]); }));
    if (sendApi()) acts.appendChild(txtBtn("", t("act.sendApp"), function () { sendCustomer(c); }));
    box.appendChild(acts);

    // details
    var facts = el("dl", "facts");
    function fact(label, node) {
      facts.appendChild(el("dt", "", label));
      var dd = el("dd");
      if (typeof node === "string") dd.textContent = node; else dd.appendChild(node);
      facts.appendChild(dd);
    }
    if (c.afm) {
      var af = el("span", "", c.afm + " ");
      var isGr = !c.country || /^(gr|greece|ελλάδα|ελλαδα|hellas)$/i.test(c.country.trim());
      if (isGr) {
        var ok = C.validAfm(c.afm);
        af.appendChild(el("span", ok ? "hint ok" : "hint warn", "(" + t(ok ? "afm.ok" : "afm.bad") + ")"));
      }
      fact(t("fact.afm"), af);
    }
    if (c.doy) fact(t("fact.doy"), c.doy);
    if (c.job) fact(t("fact.job"), c.job);
    if (c.addr) fact(t("fact.addr"), c.addr);
    if (c.country) fact(t("fact.country"), c.country);
    if (c.phone) { var pa = el("a", "", c.phone); pa.href = telHref(c.phone); fact(t("fact.phone"), pa); }
    if (c.email) {
      var ea = el("a", "", c.email);
      ea.href = "mailto:" + c.email;
      ea.addEventListener("click", function (e) { e.preventDefault(); writeEmail(c.email, c.name); });
      fact(t("fact.email"), ea);
    }
    var web = safeUrl(c.web);
    if (web) {
      var wa = el("a", "", c.web);
      wa.href = web; wa.target = "_blank"; wa.rel = "noopener noreferrer";
      fact(t("fact.web"), wa);
    }
    if (c.src) fact(t("fact.src"), c.src);
    if (c.tags && c.tags.length) {
      var tg = el("span", "chips");
      tg.style.margin = "0";
      c.tags.forEach(function (id) {
        var x = tagOf(id);
        if (!x) return;
        var ch = el("span", "chip tag");
        var dot = el("span", "dot"); dot.style.background = COLORS[x.col];
        ch.appendChild(dot); ch.appendChild(el("span", "", x.name));
        tg.appendChild(ch);
      });
      fact(t("fact.tags"), tg);
    }
    if (c.ct) fact(t("fact.since"), fmtDate(C.ymdOf(c.ct)));
    if (facts.childNodes.length) {
      var si = el("div", "sec");
      si.appendChild(secHead(t("sec.info")));
      si.appendChild(facts);
      box.appendChild(si);
    }
    if (c.note) {
      var sn = el("div", "sec");
      sn.appendChild(secHead(t("sec.notes")));
      sn.appendChild(el("p", "notes", c.note));
      box.appendChild(sn);
    }

    // people
    var sp = el("div", "sec");
    var ph = secHead(t("sec.people"));
    var addP = el("button", "link-btn", t("people.add"));
    addP.type = "button";
    addP.addEventListener("click", function () { personEditor(c, -1); });
    ph.appendChild(el("span", "spacer"));
    ph.appendChild(addP);
    sp.appendChild(ph);
    if (!c.people || !c.people.length) sp.appendChild(el("p", "hint", t("people.none")));
    (c.people || []).forEach(function (p, i) {
      var v = personView(p);
      var row = el("div", "person");
      var main = el("button", "row-main link-like");
      main.type = "button";
      main.style.cssText = "background:none;border:none;text-align:left;padding:0;";
      main.appendChild(el("div", "row-title", v.name + (p.role ? " · " + p.role : "")));
      var line = [v.phone, v.email].filter(Boolean).join(" · ");
      if (v.gone) line = t("people.gone");
      if (line) main.appendChild(el("div", "row-sub", line));
      main.addEventListener("click", function () { personEditor(c, i); });
      row.appendChild(main);
      if (v.phone) {
        var a = el("a", "icon-btn mini");
        a.href = telHref(v.phone);
        a.innerHTML = UI.call;
        a.setAttribute("aria-label", t("act.call") + " " + v.name);
        a.title = t("act.call");
        row.appendChild(a);
      }
      if (v.email) row.appendChild(iconBtn("mail", t("act.mail") + " " + v.name, function () { writeEmail(v.email, v.name); }, "mini"));
      if (v.linked) row.appendChild(iconBtn("contact", t("people.open"), function () { openContact(p.c); }, "mini"));
      sp.appendChild(row);
    });
    box.appendChild(sp);
    renderCtDiffs(box, c);
    renderLinks(box, c);

    // sub-tabs
    var custActs = data.acts.filter(function (a) { return a.cust === c.id; })
      .sort(function (a, b) { return b.at - a.at || (a.id < b.id ? 1 : -1); });
    var custDeals = data.deals.filter(function (d) { return d.cust === c.id; });
    var custFups = data.fups.filter(function (f) { return f.cust === c.id; });
    var openF = custFups.filter(function (f) { return !f.done; });
    var subs = [["ov", t("sub.ov")], ["hist", t("sub.hist") + " (" + histCount(c, custActs) + ")"],
                ["deals", t("sub.deals") + " (" + custDeals.length + ")"],
                ["fups", t("sub.fups") + " (" + openF.length + ")"]];
    var docs = docsFor(c);
    if (docs) subs.push(["docs", t("sub.docs") + " (" + (docs.inv.rows.length + docs.quotes.length) + ")"]);
    else if (prefs.sub === "docs") prefs.sub = "hist";
    var st = el("div", "subtabs");
    st.setAttribute("role", "tablist");
    subs.forEach(function (s) {
      var b = el("button", "subtab" + (prefs.sub === s[0] ? " on" : ""), s[1]);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", prefs.sub === s[0] ? "true" : "false");
      b.addEventListener("click", function () { prefs.sub = s[0]; savePrefs(); renderDetail(); });
      st.appendChild(b);
    });
    box.appendChild(st);
    var pane = el("div", "");
    box.appendChild(pane);
    if (prefs.sub === "ov") {
      renderOverview(pane, c);
      // Files › Documents linked to this customer (DOCS-1 W4, read-only)
      if (window.OrosDocsLinks) window.OrosDocsLinks.attach(pane, "crm", function (r) { return r && r.cust === c.id; });
    }
    else if (prefs.sub === "hist") renderHistory(pane, c, custActs);
    else if (prefs.sub === "deals") renderCustDeals(pane, c, custDeals);
    else if (prefs.sub === "docs") renderCustDocs(pane, c, docs);
    else renderCustFups(pane, c, custFups);
  }

  // CT-CRM: details that differed from the linked contact before the
  // link; nothing changes until the user keeps one side.
  function syncHost() {
    try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; }
  }
  function contactsRaw() {
    try { return JSON.parse(localStorage.getItem(CONTACTS_KEY) || "null"); } catch (e) { return null; }
  }
  function contactsMerge() {
    var h = syncHost();
    try { return (h && h.OrosContactsMerge) || window.OrosContactsMerge || null; } catch (e) { return null; }
  }
  function renderCtDiffs(box, c) {
    if (!CS || c.kind !== "person") return;
    var ctd = contactsRaw();
    var list = ctd ? CS.diffs(C, contactsMerge(), data, ctd, c.id) : [];
    if (!list.length) return;
    var sec = el("div", "sec ctdiff");
    sec.appendChild(secHead(t("sec.ctdiff")));
    sec.appendChild(el("p", "hint", t("ctdiff.hint")));
    list.forEach(function (x) {
      var row = el("div", "person");
      var main = el("div", "row-main");
      main.appendChild(el("div", "row-title", t("ed." + x.k)));
      main.appendChild(el("div", "row-sub", t("ctdiff.crm", { v: x.crm || t("ctdiff.empty") })));
      main.appendChild(el("div", "row-sub", t("ctdiff.ct", { v: x.ct || t("ctdiff.empty") })));
      row.appendChild(main);
      var acts = el("div", "ctdiff-acts");
      if (x.crm || x.k !== "name") acts.appendChild(button(t("ctdiff.keepCrm"), "", function () { keepSide(c, x.k, "crm"); }));
      if (x.ct || x.k !== "name") acts.appendChild(button(t("ctdiff.keepCt"), "", function () { keepSide(c, x.k, "ct"); }));
      row.appendChild(acts);
      sec.appendChild(row);
    });
    box.appendChild(sec);
  }
  function keepSide(c, k, which) {
    var ctd = contactsRaw();
    var next = ctd ? CS.keep(C, contactsMerge(), data, ctd, c.id, k, which, stamp(C.byId(data.cust, c.id))) : null;
    if (!next) return;
    data = next;
    if (commit()) showToast(t("ctdiff.done", { f: t("ed." + k) }));
  }

  function secHead(label) {
    var h = el("div", "sec-head");
    h.appendChild(el("h3", "sec-title", label));
    return h;
  }
  function addLine(pane, label, fn) {
    var h = el("div", "sec-head");
    h.appendChild(el("span", "spacer"));
    var b = el("button", "link-btn", label);
    b.type = "button";
    b.addEventListener("click", fn);
    h.appendChild(b);
    pane.appendChild(h);
  }

  // ----- One timeline (partner card W3, crm/timeline.js) -----
  var tlGroup = "", tlMore = 0;   // session only: the group shown, how many more pages
  var TL_ICON = { won: "deal", lost: "deal", inv: "doc", cred: "doc", pay: "doc", bill: "doc", bpay: "doc",
                  stmt: "doc", roy: "doc", bin: "doc", bout: "doc", po: "log", recv: "log", ship: "log",
                  settle: "log", back: "log", work: "clock" };
  function timelineOf(c) {
    var TL = window.OrosCrmTimeline;
    if (!TL) return null;
    return TL.build({ data: data, cust: c, links: C.linksOf(data, c), tz: new Date().getTimezoneOffset(), day: todayYmd(),
      inv: invData(), I: window.OrosInvoicesCore, alsoInv: invLinks(c), stock: stockData(), S: window.OrosStockCore,
      ts: tsData(), pub: pubData(), bud: readForeign("oros-budget-data", function (raw) { return JSON.parse(raw); }) });
  }
  function tlLine(e) {
    var bits = [t("tl." + e.k)];
    if (e.n) bits.push(e.n);
    if (typeof e.amt === "number" && (e.amt || e.k !== "stmt")) bits.push(e.cur ? curMoney(e.amt, e.cur) : money(e.amt));
    if (e.q) bits.push(t("tl.pcs", { q: pieces(e.q) }));
    if (e.ms) bits.push(t("ov.h", { n: (Math.round(e.ms / 360000) / 10).toLocaleString(LOCALE) }));
    return bits.join(" · ");
  }
  function renderHistory(pane, c, list) {
    addLine(pane, t("hist.add"), function () { logEditor(null, c.id); });
    var all = tlCache && tlCache.id === c.id ? tlCache.all : timelineOf(c);
    tlCache = null;
    if (all) {
      var TL = window.OrosCrmTimeline, groups = TL.GROUPS.filter(function (g) { return TL.filter(all, g).length; });
      if (groups.length > 1) {
        var chips = el("div", "chips");
        [""].concat(groups).forEach(function (g) {
          var b = el("button", "chip" + (tlGroup === g ? " on" : ""), t("tl.g." + (g || "all")));
          b.type = "button";
          b.setAttribute("aria-pressed", tlGroup === g ? "true" : "false");
          b.addEventListener("click", function () { tlGroup = g; tlMore = 0; renderDetail(); });
          chips.appendChild(b);
        });
        pane.appendChild(chips);
      } else tlGroup = "";
      var shown = TL.filter(all, tlGroup);
      if (!shown.length) { pane.appendChild(el("p", "hint", t("hist.none"))); return; }
      var box = el("div", "timeline"), limit = 150 * (tlMore + 1);
      shown.slice(0, limit).forEach(function (e) {
        if (e.k === "act") {
          var a = C.byId(data.acts, e.act);
          if (a) box.appendChild(actItem(a, c));
          return;
        }
        var it = el("button", "tl-item");
        it.type = "button";
        it.style.textAlign = "left";
        var ico = el("span", "tl-ico");
        ico.innerHTML = UI[TL_ICON[e.k] || "log"];
        it.appendChild(ico);
        var main = el("span", "row-main");
        main.appendChild(el("span", "tl-when", [fmtDate(e.day), t("tl.app." + (e.open ? e.open.app : "crm"))].join(" · ")));
        main.appendChild(el("span", "tl-text", tlLine(e)));
        if (e.text) main.appendChild(el("span", "tl-when", e.text));
        if (e.from) main.appendChild(el("span", "tl-when", fmtDate(e.from) + " – " + fmtDate(e.day)));
        it.appendChild(main);
        it.addEventListener("click", function () {
          if (e.deal) { var d = C.byId(data.deals, e.deal); if (d) dealEditor(d, c.id); return; }
          if (e.open) openIn(e.open.app, e.open.target);
        });
        box.appendChild(it);
      });
      pane.appendChild(box);
      if (shown.length > limit) addLine(pane, t("tl.more", { n: shown.length - limit }), function () { tlMore++; renderDetail(); });
      return;
    }
    if (!list.length) { pane.appendChild(el("p", "hint", t("hist.none"))); return; }
    var tl = el("div", "timeline");
    list.forEach(function (a) { tl.appendChild(actItem(a, c)); });
    pane.appendChild(tl);
  }
  var tlCache = null;   // one build per drawing: the tab's count, then the list
  function histCount(c, acts) {
    var all = timelineOf(c);
    tlCache = { id: c.id, all: all };
    return all ? all.length : acts.length;
  }
  function actItem(a, c) {
    var it = el("button", "tl-item");
    it.type = "button";
    it.style.textAlign = "left";
    var ico = el("span", "tl-ico");
    ico.innerHTML = UI[KIND_ICON[a.k]];
    it.appendChild(ico);
    var main = el("span", "row-main");
    var dealRow = a.deal ? C.byId(data.deals, a.deal) : null;
    var meta = [t("k." + a.k), fmtMs(a.at), a.who || "", dealRow ? dealRow.title : ""].filter(Boolean).join(" · ");
    main.appendChild(el("span", "tl-when", meta));
    if (a.text) main.appendChild(el("span", "tl-text", a.text));
    it.appendChild(main);
    it.addEventListener("click", function () { logEditor(a, c.id); });
    return it;
  }

  function dealRowEl(d, showCust) {
    var b = el("button", "deal");
    b.type = "button";
    b.appendChild(el("div", "deal-title", d.title));
    var c = C.byId(data.cust, d.cust);
    var bits = [];
    if (showCust) bits.push(c ? c.name : t("unknown"));
    if (!showCust || !C.isOpen(d)) bits.push(stageName(d.stage));
    if (C.isOpen(d)) bits.push(t("pipe.prob", { p: C.dealProb(d, data) }));
    if (d.close && C.isOpen(d)) bits.push(relDay(d.close));
    if (d.cd && !C.isOpen(d)) bits.push(fmtDate(d.cd));
    b.appendChild(el("div", "deal-sub", bits.join(" · ")));
    b.appendChild(el("div", "deal-val", money(d.val)));
    b.addEventListener("click", function () { dealEditor(d, d.cust); });
    return b;
  }
  function renderCustDeals(pane, c, list) {
    addLine(pane, t("deals.add"), function () { dealEditor(null, c.id); });
    if (!list.length) { pane.appendChild(el("p", "hint", t("deals.none"))); return; }
    var box = el("div", "rows");
    var order = C.stages(data).map(function (x) { return x.id; });
    var rank = function (d) { return order.indexOf(C.stageOf(data, d).id); };
    list.slice().sort(function (a, b) {
      var oa = C.isOpen(a) ? 0 : 1, ob = C.isOpen(b) ? 0 : 1;
      return oa - ob || rank(b) - rank(a) || b.m - a.m;
    }).forEach(function (d) { box.appendChild(dealRowEl(d, false)); });
    pane.appendChild(box);
  }

  // ----- Invoices and Quote (phase 3, BR-CRM-INV and BR-Q1) -----
  // Read-only: oros-invoices-data only through OrosInvoicesCore,
  // oros-quote-data only through OrosQuoteCore. Both are parsed once
  // per stored string.
  var INV_KEY = "oros-invoices-data", QUOTE_KEY = "oros-quote-data";
  var invCache = { raw: undefined, data: null }, quoteCache = { raw: undefined, data: null };
  function invData() {
    var I = window.OrosInvoicesCore;
    if (!I) return null;
    var raw = null;
    try { raw = localStorage.getItem(INV_KEY); } catch (e) {}
    if (raw !== invCache.raw) {
      invCache.raw = raw;
      try { invCache.data = raw ? I.parse(raw) : null; } catch (e) { invCache.data = null; }
    }
    return invCache.data;
  }
  function quoteData() {
    if (!window.OrosQuoteCore) return null;
    var raw = null;
    try { raw = localStorage.getItem(QUOTE_KEY); } catch (e) {}
    if (raw !== quoteCache.raw) {
      quoteCache.raw = raw;
      try { quoteCache.data = raw ? JSON.parse(raw) : null; } catch (e) { quoteCache.data = null; }
    }
    return quoteCache.data;
  }
  // null when neither app can be reached (the tab stays hidden)
  function docsFor(c) {
    if (!canInvoice() && !canQuote()) return null;
    var di = invData(), dq = quoteData();
    return {
      inv: di ? window.OrosInvoicesCore.byCrm(di, c.id, todayYmd(), invLinks(c)) : { rows: [], totals: {} },
      quotes: dq ? window.OrosQuoteCore.forClient(dq, { name: c.name, afm: c.afm }) : []
    };
  }
  function canInvoice() {
    var s = shell();
    return !!(s && typeof s.__orosOpenAt === "function" && window.OrosInvoicesCore);
  }
  function canQuote() {
    var s = shell();
    return !!(s && typeof s.__orosOpenQuoteNew === "function" && typeof s.__orosOpenQuote === "function");
  }
  function openInvoices(target) {
    var s = shell();
    if (s && typeof s.__orosOpenAt === "function") s.__orosOpenAt("invoices", target);
    else showToast(t("toast.noInv"));
  }
  // BR-CRM-INV 1: a prefilled draft in Invoices, saved only there.
  // From a won deal: one line (title, 1, value) and ref crm/deal id.
  // Payloads: C.invoicePrefill / C.quotePrefill.
  function newInvoice(c, d) { openInvoices({ "new": C.invoicePrefill(c, d, data.prefs.cur) }); }
  // BR-Q1: a new unsaved draft in Quote. Quote needs at least one
  // line (any ISO currency since Quote wave 46).
  function newQuote(c, d) {
    var s = shell();
    if (!s || typeof s.__orosOpenQuoteNew !== "function") { showToast(t("toast.noQuote")); return; }
    var p = C.quotePrefill(c, d, data.prefs.cur);
    if (!p) { showToast(t("toast.quoteCur")); return; }
    if (!s.__orosOpenQuoteNew(p)) showToast(t("toast.noQuote"));
  }
  function curMoney(cents, cur) { return C.moneyStr(cents, cur, LANG); }
  function renderCustDocs(pane, c, docs) {
    var si = el("div", "sec");
    var hi = secHead(t("docs.inv"));
    if (canInvoice()) {
      hi.appendChild(el("span", "spacer"));
      if (docs.inv.rows.length) {
        var all = el("button", "link-btn", t("docs.allInv"));
        all.type = "button";
        all.addEventListener("click", function () { openInvoices({ client: { crm: c.id, afm: c.afm || "", name: c.name } }); });
        hi.appendChild(all);
      }
      var ni = el("button", "link-btn", "+ " + t("act.inv"));
      ni.type = "button";
      ni.addEventListener("click", function () { newInvoice(c, null); });
      hi.appendChild(ni);
    }
    si.appendChild(hi);
    Object.keys(docs.inv.totals).sort().forEach(function (cur) {
      var x = docs.inv.totals[cur];
      var line = t("docs.tot", { i: curMoney(x.invoiced, cur), p: curMoney(x.paid, cur) });
      if (x.open > 0) line += " · " + t("docs.open", { v: curMoney(x.open, cur) });
      var p = el("p", "doc-tot", line);
      if (x.overdue > 0) {
        p.appendChild(document.createTextNode(" · "));
        p.appendChild(el("span", "late", t("docs.overdue", { v: curMoney(x.overdue, cur) })));
      }
      si.appendChild(p);
    });
    if (!docs.inv.rows.length) si.appendChild(el("p", "hint", t("docs.invNone")));
    else {
      var rows = el("div", "rows");
      docs.inv.rows.slice(0, 30).forEach(function (r) {
        rows.appendChild(docRow(r.no || t("ik." + r.kind), [t("ik." + r.kind), r.date ? fmtDate(r.date) : ""],
          curMoney(r.total, r.cur), "is." + r.status, r.status === "overdue",
          function () { openInvoices({ invoice: r.id }); }));
      });
      si.appendChild(rows);
    }
    pane.appendChild(si);

    var sq = el("div", "sec");
    var hq = secHead(t("docs.quote"));
    if (canQuote()) {
      hq.appendChild(el("span", "spacer"));
      var nq = el("button", "link-btn", "+ " + t("act.quote"));
      nq.type = "button";
      nq.addEventListener("click", function () { newQuote(c, null); });
      hq.appendChild(nq);
    }
    sq.appendChild(hq);
    if (!docs.quotes.length) sq.appendChild(el("p", "hint", t("docs.quoteNone")));
    else {
      var qr = el("div", "rows");
      docs.quotes.slice(0, 30).forEach(function (q) {
        qr.appendChild(docRow(q.num || t("act.quote"), [q.date ? fmtDate(q.date) : ""],
          curMoney(Math.round(q.total * 100), q.cur), "qs." + q.status, false,
          function () { var s = shell(); if (s && typeof s.__orosOpenQuote === "function") s.__orosOpenQuote(q.id); }));
      });
      sq.appendChild(qr);
    }
    pane.appendChild(sq);
  }
  function docRow(title, bits, amount, stKey, late, fn) {
    var b = el("button", "row doc-row");
    b.type = "button";
    var main = el("span", "row-main");
    main.appendChild(el("span", "row-title", title));
    var sub = el("span", "row-sub", bits.filter(Boolean).join(" · ") + " · ");
    sub.appendChild(el("span", late ? "late" : "", t(stKey)));
    main.appendChild(sub);
    b.appendChild(main);
    b.appendChild(el("span", "deal-val", amount));
    b.addEventListener("click", fn);
    return b;
  }
  // Dashboard: what CRM customers still owe, per currency (BR-CRM-INV 3).
  function unpaidTotals() {
    var di = invData();
    if (!di || !window.OrosInvoicesCore) return null;
    var out = {}, any = false, today = todayYmd();
    data.cust.forEach(function (c) {
      var tt = window.OrosInvoicesCore.byCrm(di, c.id, today, invLinks(c)).totals;
      Object.keys(tt).forEach(function (cur) {
        any = true;
        var o = out[cur] || (out[cur] = { open: 0, overdue: 0 });
        o.open += tt[cur].open; o.overdue += tt[cur].overdue;
      });
    });
    return any ? out : null;
  }

  function fupRowEl(f, showCust) {
    var wrap = el("div", "ag-row");
    var chk = el("button", "check");
    chk.type = "button";
    chk.setAttribute("aria-label", t("ag.done") + ": " + f.text);
    chk.title = t("ag.done");
    chk.addEventListener("click", function () { doneFup(f); });
    if (!f.done) wrap.appendChild(chk);
    var b = el("button", "row");
    b.type = "button";
    var main = el("span", "row-main");
    main.appendChild(el("span", "row-title", f.text));
    var c = C.byId(data.cust, f.cust);
    var sub = el("span", "row-sub");
    var when = relDay(f.d) + (f.t ? " " + f.t : "");
    if (f.done) sub.appendChild(document.createTextNode(t("fups.done") + " · " + fmtDate(f.done)));
    else sub.appendChild(el("span", f.d < todayYmd() ? "late" : (f.d === todayYmd() ? "due-today" : ""), when));
    var dealRow = f.deal ? C.byId(data.deals, f.deal) : null;
    var extra = [showCust && c ? c.name : "", dealRow ? dealRow.title : ""].filter(Boolean).join(" · ");
    if (extra) sub.appendChild(document.createTextNode(" · " + extra));
    main.appendChild(sub);
    b.appendChild(main);
    b.addEventListener("click", function () {
      if (showCust) fupMenu(f); else fupEditor(f, f.cust);
    });
    wrap.appendChild(b);
    if (!f.done && !showCust) wrap.appendChild(iconBtn("more", t("aria.more"), function () { fupMenu(f); }, "mini"));
    return wrap;
  }
  function renderCustFups(pane, c, list) {
    addLine(pane, t("fups.add"), function () { fupEditor(null, c.id); });
    var open = list.filter(function (f) { return !f.done; }).sort(function (a, b) {
      return a.d < b.d ? -1 : (a.d > b.d ? 1 : ((a.t || "") < (b.t || "") ? -1 : 1));
    });
    var done = list.filter(function (f) { return f.done; }).sort(function (a, b) { return a.done < b.done ? 1 : -1; });
    if (!open.length && !done.length) { pane.appendChild(el("p", "hint", t("fups.none"))); return; }
    var box = el("div", "rows");
    open.forEach(function (f) { box.appendChild(fupRowEl(f, false)); });
    pane.appendChild(box);
    if (done.length) {
      var det = el("details", "more");
      det.appendChild(el("summary", "", t("fups.done") + " (" + done.length + ")"));
      var db = el("div", "rows");
      done.slice(0, 50).forEach(function (f) { db.appendChild(fupRowEl(f, false)); });
      det.appendChild(db);
      pane.appendChild(det);
    }
  }

  // ---------- 7. Pipeline ----------
  var dragId = "";
  var stagePicked = false;   // phones: the user chose a stage this session
  function renderPipeline() {
    var box = $("view-pipe");
    box.innerHTML = "";
    if (!data.deals.length) {
      var e = el("div", "empty");
      e.appendChild(el("p", "", t("pipe.empty")));
      e.appendChild(txtBtn("plus", t("add.deal"), function () { dealEditor(null, ""); }, "primary"));
      box.appendChild(e);
      return;
    }
    var p = C.pipeline(data), s = C.dashboard(data, Date.now(), todayYmd());
    var st = C.stages(data), ids = st.map(function (x) { return x.id; });
    if (ids.indexOf(prefs.stage) < 0) prefs.stage = ids[0];
    // phones open on the first stage that has deals, until one is picked
    if (!stagePicked && !p[prefs.stage].n) {
      for (var si = 0; si < ids.length; si++) if (p[ids[si]].n) { prefs.stage = ids[si]; break; }
    }
    var isOpenStage = function (id) { return id !== "won" && id !== "lost"; };
    var sum = el("div", "pipe-sum");
    [t("pipe.open", { n: s.openN }), t("pipe.val", { v: money(s.openVal) }), t("pipe.w", { v: money(s.openW) }),
     t("pipe.wonM", { v: money(s.wonMonth) })].forEach(function (x, i) {
      var sp = el("span");
      sp.textContent = x;
      if (i === 0) sp.style.fontWeight = "800";
      sum.appendChild(sp);
    });
    box.appendChild(sum);

    var limit = C.addDays(todayYmd(), -90);
    function stageDeals(stage) {
      var list = data.deals.filter(function (d) { return C.stageOf(data, d, st).id === stage; });
      if (stage === "won" || stage === "lost") {
        list.sort(function (a, b) { return (a.cd || "") < (b.cd || "") ? 1 : -1; });
      } else {
        list.sort(function (a, b) { return b.val - a.val || (a.id < b.id ? -1 : 1); });
      }
      return list;
    }

    // wide: a board with drag and drop
    var board = el("div", "board");
    board.style.gridTemplateColumns = "repeat(" + ids.length + ", minmax(190px, 1fr))";
    ids.forEach(function (stage) {
      var col = el("div", "col");
      col.dataset.stage = stage;
      var head = el("div", "col-head");
      head.appendChild(el("div", "col-name", stageName(stage) + " · " + p[stage].n));
      head.appendChild(el("div", "col-sum", money(p[stage].val) +
        (isOpenStage(stage) ? " · " + t("pipe.w", { v: money(p[stage].wval) }) : "")));
      col.appendChild(head);
      var cards = el("div", "col-cards");
      var list = stageDeals(stage), older = 0;
      list.forEach(function (d) {
        if ((stage === "won" || stage === "lost") && d.cd && d.cd < limit) { older++; return; }
        var card = dealRowEl(d, true);
        card.draggable = true;
        card.addEventListener("dragstart", function (e) {
          dragId = d.id;
          try { e.dataTransfer.setData("text/plain", d.id); e.dataTransfer.effectAllowed = "move"; } catch (err) {}
        });
        card.addEventListener("dragend", function () { dragId = ""; });
        cards.appendChild(card);
      });
      if (older) cards.appendChild(el("div", "more-n", t("pipe.older", { n: older })));
      col.appendChild(cards);
      col.addEventListener("dragover", function (e) { if (dragId) { e.preventDefault(); col.classList.add("drop"); } });
      col.addEventListener("dragleave", function () { col.classList.remove("drop"); });
      col.addEventListener("drop", function (e) {
        e.preventDefault();
        col.classList.remove("drop");
        var d = C.byId(data.deals, dragId);
        dragId = "";
        if (d && C.stageOf(data, d, st).id !== stage) {
          if (stage === "lost") dealEditor(Object.assign({}, d, { stage: "lost" }), d.cust, true);
          else setStage(d, stage);
        }
      });
      board.appendChild(col);
    });
    box.appendChild(board);

    // narrow: stage chips + a list with "move to stage"
    var chips = el("div", "stage-chips");
    ids.forEach(function (stage) {
      var b = el("button", "chip" + (prefs.stage === stage ? " on" : ""), stageName(stage) + " " + p[stage].n);
      b.type = "button";
      b.setAttribute("aria-pressed", prefs.stage === stage ? "true" : "false");
      b.addEventListener("click", function () { prefs.stage = stage; stagePicked = true; savePrefs(); renderPipeline(); });
      chips.appendChild(b);
    });
    box.appendChild(chips);
    var mob = el("div", "rows mob-list");
    var cur = p[prefs.stage];
    mob.appendChild(el("div", "col-sum", money(cur.val) +
      (isOpenStage(prefs.stage) ? " · " + t("pipe.w", { v: money(cur.wval) }) : "")));
    var ml = stageDeals(prefs.stage);
    if (!ml.length) mob.appendChild(el("p", "hint", t("deals.none")));
    ml.slice(0, LIST_CAP).forEach(function (d) {
      var row = el("div", "deal-row");
      row.appendChild(dealRowEl(d, true));
      row.appendChild(iconBtn("more", t("pipe.move"), function () { stageMenu(d); }, "mini"));
      mob.appendChild(row);
    });
    box.appendChild(mob);
  }

  function stageMenu(d) {
    var dlg = makeDialog("crm-stage");
    dlg.appendChild(el("h2", "dlg-title", t("pipe.move")));
    var list = el("div", "sheet-list");
    var curId = C.stageOf(data, d).id;
    C.stages(data).forEach(function (sx) {
      var stage = sx.id;
      var b = button(stageName(stage), "sheet-btn" + (curId === stage ? " primary" : ""), function () {
        dlg.close();
        if (stage === curId) return;
        if (stage === "lost") dealEditor(Object.assign({}, d, { stage: "lost" }), d.cust, true);
        else setStage(d, stage);
      });
      list.appendChild(b);
    });
    dlg.appendChild(list);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ---------- 8. Agenda ----------
  function renderAgenda() {
    var box = $("view-agenda");
    box.innerHTML = "";
    var ag = C.agenda(data, todayYmd(), 7);
    if (!ag.late.length && !ag.today.length && !ag.soon.length) {
      var e = el("div", "empty");
      e.appendChild(el("p", "", t("ag.empty")));
      if (data.cust.length) e.appendChild(txtBtn("plus", t("add.fup"), function () { fupEditor(null, ""); }, "primary"));
      box.appendChild(e);
      return;
    }
    [["late", ag.late], ["today", ag.today], ["soon", ag.soon]].forEach(function (g) {
      if (!g[1].length) return;
      var sec = el("section", "ag-sec");
      var h = secHead(t("ag." + g[0]) + " (" + g[1].length + ")");
      if (g[0] === "late") h.firstChild.classList.add("late");
      sec.appendChild(h);
      var rows = el("div", "rows");
      g[1].forEach(function (f) { rows.appendChild(fupRowEl(f, true)); });
      sec.appendChild(rows);
      box.appendChild(sec);
    });
  }

  function fupMenu(f) {
    var c = C.byId(data.cust, f.cust);
    var dlg = makeDialog("crm-fupmenu");
    dlg.appendChild(el("h2", "dlg-title", f.text));
    if (c) dlg.appendChild(el("p", "dlg-sub", c.name + " · " + relDay(f.d) + (f.t ? " " + f.t : "")));
    var list = el("div", "sheet-list");
    function item(icon, label, fn) {
      var b = button("", "sheet-btn", function () { dlg.close(); fn(); });
      b.innerHTML = UI[icon] || "";
      b.appendChild(el("span", "", label));
      list.appendChild(b);
    }
    item("todo", t("ag.done"), function () { doneFup(f); });
    item("clock", t("ag.snooze1"), function () { snooze(f, 1); });
    item("clock", t("ag.snooze7"), function () { snooze(f, 7); });
    item("edit", t("ag.edit"), function () { fupEditor(f, f.cust); });
    if (window.OrosCrmRs && window.OrosCrmRs.pfKind(f.id) === "fup") item("note", t("pf.view"), function () { pfView(f.id); });
    if (window.OrosCrmDetails && window.OrosCrmDetails.dtKind(f.id) === "fup" && !dtAnswered(f.id)) item("note", t("dt.view"), function () { dtReview(f.id); });
    if (c) item("users", c.name, function () { selectCust(c.id); });
    if (canTodo()) item("todo", t("ag.todo"), function () { sendToTodo(f); });
    dlg.appendChild(list);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ---------- 9. Dashboard ----------
  function tile(label, value, sub, fn) {
    var b = el(fn ? "button" : "div", "tile");
    if (fn) { b.type = "button"; b.addEventListener("click", fn); }
    b.appendChild(el("span", "", label));
    b.appendChild(el("span", "tile-val", value));
    if (sub) b.appendChild(el("span", "", sub));
    return b;
  }
  // Contracts on the Dashboard (CTR-DASH): three tiles and the first
  // five that need a decision, each opening its quick actions.
  function ctrDashSec(cs, today) {
    var sec = el("section", "sec");
    var tiles = el("div", "tiles");
    function go(f) { return function () { prefs.cf = f; savePrefs(); setTab("ctr"); }; }
    tiles.appendChild(tile(t("d.ctrOn"), String(cs.on), t("d.ctrOnSub", { n: cs.n }), go("all")));
    tiles.appendChild(tile(t("d.ctrNeeds"), String(cs.needs), t("d.ctrNeedsSub", { e: cs.needEnded, s: cs.needSoon }), go("needs")));
    var nx = cs.next;
    tiles.appendChild(tile(t("d.ctrNext"), nx ? fmtDate(nx.ctr.to) : t("d.ctrNone"), nx ? nx.ctr.t : "", nx ? function () { ctrActions(nx.ctr.id); } : null));
    sec.appendChild(tiles);
    var need = C.ctrAll(data, today, "needs");
    if (need.length) {
      sec.appendChild(secHead(t("d.ctrList")));
      var rows = el("div", "rows");
      need.slice(0, 5).forEach(function (r) { rows.appendChild(ctrRowEl(r, true)); });
      sec.appendChild(rows);
      if (need.length > 5) {
        var more = el("button", "link-btn", t("d.ctrAll"));
        more.type = "button";
        more.addEventListener("click", go("needs"));
        sec.appendChild(more);
      }
    }
    return sec;
  }
  function renderDash() {
    var box = $("view-dash");
    box.innerHTML = "";
    if (!data.cust.length) { box.appendChild(el("div", "empty", t("d.none"))); return; }
    var now = Date.now(), today = todayYmd();
    var s = C.dashboard(data, now, today);
    // Sales tiles and the stage bars only once there is a deal: someone
    // who never uses the Pipeline sees no row of zeros.
    var sales = data.deals.length > 0;
    var cs = (data.ctr || []).length ? C.ctrDash(data, today) : null;
    if (cs) box.appendChild(ctrDashSec(cs, today));
    var tiles = el("div", "tiles");
    if (sales) {
      tiles.appendChild(tile(t("d.open"), money(s.openVal), t("d.openSub", { n: s.openN, w: money(s.openW) }), function () { setTab("pipe"); }));
      tiles.appendChild(tile(t("d.wonM"), money(s.wonMonth), ""));
      tiles.appendChild(tile(t("d.wonY"), money(s.wonYear), ""));
      tiles.appendChild(tile(t("d.rate"), s.winRate === null ? t("d.rateNone") : s.winRate + "%", t("d.rateSub")));
    }
    tiles.appendChild(tile(t("d.late"), String(s.late), "", function () { setTab("agenda"); }));
    tiles.appendChild(tile(t("d.today"), String(s.today), "", function () { setTab("agenda"); }));
    tiles.appendChild(tile(t("d.forgot"), String(s.forgotten), t("d.forgotSub", { n: data.prefs.forget }), function () {
      prefs.filter = "forgot"; prefs.tag = ""; $("cust-q").value = ""; prefs.sel = ""; setTab("cust");
    }));
    tiles.appendChild(tile(t("d.leads"), String(s.newLeads), t("d.leadsSub"), function () {
      prefs.filter = "lead"; prefs.tag = ""; $("cust-q").value = ""; setTab("cust");
    }));
    var up = unpaidTotals();
    if (up) {
      var curs = Object.keys(up).sort(function (a, b) { return (a === data.prefs.cur ? -1 : 0) - (b === data.prefs.cur ? -1 : 0) || (a < b ? -1 : 1); });
      var od = curs.filter(function (k) { return up[k].overdue > 0; });
      tiles.appendChild(tile(t("d.unpaid"), curs.map(function (k) { return curMoney(up[k].open, k); }).join(" · "),
        od.length ? t("d.unpaidSub", { v: od.map(function (k) { return curMoney(up[k].overdue, k); }).join(" · ") }) : t("d.unpaidNone"),
        function () { openInvoices({}); }));
    }
    box.appendChild(tiles);

    if (sales) dashStages(box);
    dashRest(box, s, now);
  }
  function dashStages(box) {
    var p = C.pipeline(data), max = 0;
    var openIds = C.stages(data).filter(function (x) { return x.open; }).map(function (x) { return x.id; });
    openIds.forEach(function (st) { if (p[st].val > max) max = p[st].val; });
    var sec = el("section", "sec");
    sec.appendChild(secHead(t("d.byStage")));
    var bars = el("div", "bars");
    openIds.forEach(function (st) {
      var r = el("div", "bar-row");
      r.appendChild(el("span", "", stageName(st)));
      var tr = el("div", "bar-track");
      var fill = el("div", "bar-fill");
      fill.style.width = max ? Math.max(p[st].val ? 2 : 0, Math.round(p[st].val * 100 / max)) + "%" : "0";
      tr.appendChild(fill);
      r.appendChild(tr);
      r.appendChild(el("span", "bar-num", p[st].n + " · " + money(p[st].val)));
      bars.appendChild(r);
    });
    sec.appendChild(bars);
    box.appendChild(sec);
  }
  function dashRest(box, s, now) {
    var sec2 = el("section", "sec");
    sec2.appendChild(secHead(t("d.byStatus")));
    var chips = el("div", "chips");
    C.CUST_ST.forEach(function (st) {
      var b = el("button", "chip", t("st." + st) + " " + s.byStatus[st]);
      b.type = "button";
      b.addEventListener("click", function () { prefs.filter = st; prefs.tag = ""; $("cust-q").value = ""; setTab("cust"); });
      chips.appendChild(b);
    });
    sec2.appendChild(chips);
    box.appendChild(sec2);

    var fg = C.forgotten(data, now);
    if (fg.length) {
      var sec3 = el("section", "sec");
      sec3.appendChild(secHead(t("d.forgotList")));
      var rows = el("div", "rows");
      var last = C.lastContactMap(data);
      fg.slice(0, 5).forEach(function (c) {
        var wrap = el("div", "ag-row");
        var b = el("button", "row");
        b.type = "button";
        var main = el("span", "row-main");
        main.appendChild(el("span", "row-title", c.name));
        main.appendChild(el("span", "row-sub", lastLine(last[c.id])));
        b.appendChild(main);
        b.addEventListener("click", function () { selectCust(c.id); });
        wrap.appendChild(b);
        wrap.appendChild(iconBtn("log", t("act.log"), function () { logEditor(null, c.id); }, "mini"));
        rows.appendChild(wrap);
      });
      sec3.appendChild(rows);
      box.appendChild(sec3);
    }
  }

  // ---------- 10. Editors ----------
  // A label + its input (+ hint). Inside a two-column .fld-row each
  // field gets its own cell.
  function field(parent, label, input, hint) {
    var id = "f" + Math.random().toString(36).slice(2, 9);
    var box = parent;
    if (parent.classList && parent.classList.contains("fld-row")) { box = el("div"); parent.appendChild(box); }
    var lb = el("label", "dlg-lbl", label);
    lb.htmlFor = id;
    input.id = id;
    box.appendChild(lb);
    box.appendChild(input);
    if (hint) box.appendChild(hint);
    return input;
  }
  function inp(type, value, max, ph) {
    var i = el("input");
    i.type = type;
    if (value !== undefined && value !== null) i.value = value;
    if (max) i.maxLength = max;
    if (ph) i.placeholder = ph;
    return i;
  }
  function area(value, max, ph) {
    var a = el("textarea");
    a.value = value || "";
    if (max) a.maxLength = max;
    if (ph) a.placeholder = ph;
    return a;
  }
  function seg(options, value, onChange) {
    var box = el("div", "seg");
    box.setAttribute("role", "radiogroup");
    var cur = value;
    options.forEach(function (o) {
      var b = el("button", o[0] === cur ? "on" : "", o[1]);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", o[0] === cur ? "true" : "false");
      b.addEventListener("click", function () {
        cur = o[0];
        Array.prototype.forEach.call(box.children, function (x) { x.classList.remove("on"); x.setAttribute("aria-checked", "false"); });
        b.classList.add("on");
        b.setAttribute("aria-checked", "true");
        if (onChange) onChange(cur);
      });
      box.appendChild(b);
    });
    box.value = function () { return cur; };
    return box;
  }
  function selectEl(options, value) {
    var s = el("select");
    options.forEach(function (o) {
      var op = el("option", "", o[1]);
      op.value = o[0];
      s.appendChild(op);
    });
    s.value = value;
    return s;
  }
  function custOptions() {
    return data.cust.slice().sort(function (a, b) { return a.name.localeCompare(b.name, LOCALE); })
      .map(function (c) { return [c.id, c.name]; });
  }
  function needCustomer() {
    if (data.cust.length) return false;
    showToast(t("ed.needCust"));
    custEditor(null);
    return true;
  }
  function errorHint(dlg) {
    var h = el("p", "hint warn");
    h.hidden = true;
    h.setAttribute("role", "alert");
    return h;
  }
  function actions(dlg, onSave, onDelete) {
    var acts = el("div", "dlg-actions");
    if (onDelete) acts.appendChild(button(t("ed.delete"), "danger", onDelete));
    acts.appendChild(button(t("ed.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(t("ed.save"), "primary", onSave));
    dlg.appendChild(acts);
    dlg.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(); }
    });
  }

  // ----- Customer -----
  function custEditor(c, pre) {
    var dlg = makeDialog("crm-cust", true);
    var x = c ? Object.assign({}, c) : Object.assign({ kind: "co", st: "lead" }, pre && pre.fill);
    dlg.appendChild(el("h2", "dlg-title", t(c ? "ed.custEdit" : "ed.custNew")));
    var name;
    var kind = seg([["co", t("kind.co")], ["person", t("kind.person")]], x.kind, function (v) {
      name.placeholder = t("ed.namePh." + v);
    });
    dlg.appendChild(el("span", "dlg-lbl", t("ed.kind")));
    dlg.appendChild(kind);
    name = field(dlg, t("ed.name"), inp("text", x.name, 120, t("ed.namePh." + x.kind)));
    var nameErr = errorHint(dlg);
    dlg.appendChild(nameErr);
    var alias = field(dlg, t("ed.alias"), inp("text", x.alias, 80));
    dlg.appendChild(el("span", "dlg-lbl", t("ed.status")));
    var st = seg(C.CUST_ST.map(function (s) { return [s, t("st." + s)]; }), x.st);
    dlg.appendChild(st);
    var roles = (c ? C.rolesOf(data, c) : ((pre && pre.roles) || ["cust"])).slice();
    var roleBox = el("div", "checks");
    function drawRoles() {
      roleBox.innerHTML = "";
      C.ROLES.forEach(function (r) {
        var on = roles.indexOf(r) >= 0;
        var b = el("button", "chip" + (on ? " on" : ""), t("role." + r));
        b.type = "button";
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.addEventListener("click", function () {
          var i = roles.indexOf(r);
          if (i >= 0) { if (roles.length > 1) roles.splice(i, 1); } else roles.push(r);
          drawRoles();
        });
        roleBox.appendChild(b);
      });
    }
    drawRoles();
    dlg.appendChild(el("span", "dlg-lbl", t("ed.roles")));
    dlg.appendChild(roleBox);
    dlg.appendChild(el("p", "hint", t("ed.rolesHint")));
    var starRow = el("label", "check-row");
    var star = el("input"); star.type = "checkbox"; star.checked = !!x.star;
    starRow.appendChild(star); starRow.appendChild(el("span", "", t("ed.star")));
    dlg.appendChild(starRow);

    // tags
    var chosen = (x.tags || []).slice();
    var tagBox = el("div", "checks");
    function drawTags() {
      tagBox.innerHTML = "";
      data.tags.slice().sort(function (a, b) { return a.name.localeCompare(b.name, LOCALE); }).forEach(function (tg) {
        var on = chosen.indexOf(tg.id) >= 0;
        var b = el("button", "chip" + (on ? " on" : ""));
        b.type = "button";
        var dot = el("span", "dot"); dot.style.background = COLORS[tg.col];
        b.appendChild(dot); b.appendChild(el("span", "", tg.name));
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.addEventListener("click", function () {
          var i = chosen.indexOf(tg.id);
          if (i >= 0) chosen.splice(i, 1); else if (chosen.length < C.LIMITS.custTags) chosen.push(tg.id);
          drawTags();
        });
        tagBox.appendChild(b);
      });
      var mg = el("button", "link-btn", t("ed.tagsManage"));
      mg.type = "button";
      mg.addEventListener("click", function () { tagManager(drawTags); });
      tagBox.appendChild(mg);
    }
    drawTags();
    dlg.appendChild(el("span", "dlg-lbl", t("ed.tags")));
    dlg.appendChild(tagBox);

    var bill = el("details", "more");
    bill.open = !!(x.afm || x.doy || x.job || !c);
    bill.appendChild(el("summary", "", t("ed.billing")));
    dlg.appendChild(bill);
    var afmHint = el("p", "hint");
    var afm = field(bill, t("ed.afm"), inp("text", x.afm, 20), afmHint);
    afm.inputMode = "numeric";
    var doy = field(bill, t("ed.doy"), inp("text", x.doy, 60));
    var job = field(bill, t("ed.job"), inp("text", x.job, 80));
    var addr = field(bill, t("ed.addr"), inp("text", x.addr, 200));
    var country = field(bill, t("ed.country"), inp("text", x.country, 60));
    function checkAfm() {
      var v = afm.value.replace(/\s+/g, "");
      afmHint.textContent = "";
      afmHint.className = "hint";
      if (!v) return;
      var other = data.cust.filter(function (o) { return o.afm && o.afm === v && (!c || o.id !== c.id); })[0];
      var isGr = !country.value.trim() || /^(gr|greece|ελλάδα|ελλαδα|hellas)$/i.test(country.value.trim());
      var msgs = [];
      if (isGr && /^\d{9}$/.test(v.replace(/^(EL|GR)/i, ""))) {
        var ok = C.validAfm(v);
        msgs.push(t(ok ? "afm.ok" : "afm.bad"));
        afmHint.className = ok && !other ? "hint ok" : "hint warn";
      }
      if (other) { msgs.push(t("ed.dupAfm", { name: other.name })); afmHint.className = "hint warn"; }
      afmHint.textContent = msgs.join(" · ");
    }
    afm.addEventListener("input", checkAfm);
    country.addEventListener("input", checkAfm);
    checkAfm();

    var cd = el("details", "more");
    cd.open = !!(x.phone || x.email || x.web || !c);
    cd.appendChild(el("summary", "", t("ed.contact")));
    dlg.appendChild(cd);
    var phone = field(cd, t("ed.phone"), inp("tel", x.phone, 40));
    var email = field(cd, t("ed.email"), inp("email", x.email, 120));
    var web = field(cd, t("ed.web"), inp("url", x.web, 300));
    var srcList = el("datalist");
    srcList.id = "crm-src-list";
    var seen = {};
    data.cust.forEach(function (o) { if (o.src && !seen[o.src]) { seen[o.src] = 1; var op = el("option"); op.value = o.src; srcList.appendChild(op); } });
    var src = field(cd, t("ed.src"), inp("text", x.src, 60, t("ed.srcPh")));
    src.setAttribute("list", "crm-src-list");
    cd.appendChild(srcList);
    var note = field(dlg, t("ed.notes"), area(x.note, 2000));

    function save() {
      var nm = C.cleanText(name.value, 120);
      if (!nm) { nameErr.textContent = t("ed.nameReq"); nameErr.hidden = false; name.focus(); return; }
      var row = Object.assign({}, c || { id: C.newId(Date.now()), ct: Date.now() }, {
        name: nm, kind: kind.value(), st: st.value(), alias: alias.value, afm: afm.value, doy: doy.value, job: job.value,
        addr: addr.value, country: country.value, phone: phone.value, email: email.value, web: web.value, src: src.value,
        note: note.value, tags: chosen.filter(function (id) { return !!tagOf(id); })
      });
      if (star.checked) row.star = 1; else delete row.star;
      dlg.close();
      var saved = upsert("cust", row);
      if (saved) {
        if (JSON.stringify(C.normRoles(roles)) !== JSON.stringify(C.normRoles(C.rolesOf(data, saved)))) savePt([C.rolesRow(data, saved.id, roles)]);
      }
      if (saved && !c) { prefs.sel = saved.id; prefs.sub = "hist"; savePrefs(); if (prefs.tab !== "cust") setTab("cust"); else render(); }
      if (saved && !c && pre && pre.then) pre.then(saved);
    }
    actions(dlg, save, c ? function () {
      confirmDialog(t("confirm.cust", { name: c.name }), t("ed.delete"), true, function () { dlg.close(); removeCustomer(c); });
    } : null);
    name.addEventListener("input", function () {
      nameErr.hidden = true;
      var v = C.fold(name.value.trim());
      var dup = v && data.cust.some(function (o) { return C.fold(o.name) === v && (!c || o.id !== c.id); });
      if (dup) { nameErr.textContent = t("ed.dupName"); nameErr.hidden = false; }
    });
    showDialog(dlg);
    name.focus();
  }

  // ----- Person (index -1 = new) -----
  function personEditor(c, idx) {
    var p = idx >= 0 && c.people && c.people[idx] ? Object.assign({}, c.people[idx]) : { c: "", n: "" };
    var dlg = makeDialog("crm-person", true);
    dlg.appendChild(el("h2", "dlg-title", t(idx >= 0 ? "ed.personEdit" : "ed.personNew")));
    var linkLine = el("p", "dlg-sub");
    dlg.appendChild(linkLine);

    var pickWrap = el("div");
    dlg.appendChild(pickWrap);
    var name, phone, email;
    function drawLink() {
      linkLine.innerHTML = "";
      var ct = p.c ? contacts().map[p.c] : null;
      if (p.c) {
        linkLine.appendChild(document.createTextNode(ct ? t("ed.linked", { name: ct.name }) + " " : t("people.gone") + " "));
        var ul = el("button", "link-btn", t("ed.unlink"));
        ul.type = "button";
        ul.addEventListener("click", function () {
          if (ct) { name.value = ct.name; phone.value = ct.phone; email.value = ct.email; }
          p.c = "";
          drawLink();
        });
        linkLine.appendChild(ul);
        if (ct) {
          linkLine.appendChild(document.createTextNode(" · "));
          var op = el("button", "link-btn", t("people.open"));
          op.type = "button";
          op.addEventListener("click", function () { dlg.close(); openContact(p.c); });
          linkLine.appendChild(op);
        }
      }
      own.hidden = !!p.c;
      pickWrap.hidden = !!p.c;
    }

    // contact picker
    pickWrap.appendChild(el("span", "dlg-lbl", t("ed.fromContacts")));
    var q = inp("search", "", 60, t("ed.searchContacts"));
    q.setAttribute("aria-label", t("ed.searchContacts"));
    pickWrap.appendChild(q);
    var list = el("div", "pick-list");
    pickWrap.appendChild(list);
    function drawPick() {
      list.innerHTML = "";
      var f = C.fold(q.value.trim()), n = 0;
      var cs = contacts().list.filter(function (x) {
        return !f || C.fold(x.name + " " + x.org + " " + x.phone + " " + x.email).indexOf(f) >= 0;
      });
      cs.slice(0, 30).forEach(function (x) {
        var b = el("button", "row");
        b.type = "button";
        var main = el("span", "row-main");
        main.appendChild(el("span", "row-title", x.name));
        var sub = [x.org, x.phone, x.email].filter(Boolean).join(" · ");
        if (sub) main.appendChild(el("span", "row-sub", sub));
        b.appendChild(main);
        b.addEventListener("click", function () { p.c = x.id; p.n = x.name; drawLink(); });
        list.appendChild(b);
        n++;
      });
      if (!n) list.appendChild(el("p", "hint", t("ed.noContacts")));
    }
    q.addEventListener("input", drawPick);
    drawPick();

    var own = el("div");
    dlg.appendChild(own);
    own.appendChild(el("span", "dlg-lbl", t("ed.byName")));
    name = inp("text", p.c ? "" : p.n, 80);
    name.setAttribute("aria-label", t("ed.name"));
    own.appendChild(name);
    phone = field(own, t("ed.phone"), inp("tel", p.phone, 40));
    email = field(own, t("ed.email"), inp("email", p.email, 120));
    var role = field(dlg, t("ed.role"), inp("text", p.role, 60, t("ed.rolePh")));
    var err = errorHint(dlg);
    dlg.appendChild(err);
    drawLink();

    if (canAddContact()) {
      var addC = el("button", "link-btn", t("ed.toContacts"));
      addC.type = "button";
      var addHint = el("p", "hint", t("ed.toContactsHint"));
      function syncAdd() {
        var ok = !p.c && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()) && !!name.value.trim();
        addC.hidden = !ok; addHint.hidden = !ok;
      }
      addC.addEventListener("click", function () { addToContacts(name.value.trim(), email.value.trim()); });
      email.addEventListener("input", syncAdd);
      name.addEventListener("input", syncAdd);
      own.appendChild(addC);
      own.appendChild(addHint);
      syncAdd();
    }

    function save() {
      var row = { c: p.c, n: p.c ? (contacts().map[p.c] ? contacts().map[p.c].name : p.n) : C.cleanText(name.value, 80), role: role.value };
      if (!row.c) { row.phone = phone.value; row.email = email.value; }
      if (!row.c && !row.n) { err.textContent = t("ed.nameReq"); err.hidden = false; return; }
      var cur = C.byId(data.cust, c.id);
      if (!cur) { dlg.close(); return; }
      var people = (cur.people || []).slice();
      if (idx >= 0 && idx < people.length) people[idx] = row; else people.push(row);
      dlg.close();
      upsert("cust", Object.assign({}, cur, { people: people }));
    }
    actions(dlg, save, idx >= 0 ? function () {
      var cur = C.byId(data.cust, c.id);
      if (!cur) { dlg.close(); return; }
      var people = (cur.people || []).slice();
      people.splice(idx, 1);
      dlg.close();
      var prev = Object.assign({}, cur);
      if (upsert("cust", Object.assign({}, cur, { people: people }))) {
        undoToast(t("toast.deleted"), function () {
          var now = C.byId(data.cust, c.id);
          if (now) upsert("cust", Object.assign({}, now, { people: prev.people }));
        });
      }
    } : null);
    showDialog(dlg);
    (p.c ? role : q).focus();
  }

  // ----- Deal (lostMode: opened by a move to "Lost", asks why) -----
  function dealEditor(d, custId, lostMode) {
    if (!d && needCustomer()) return;
    var dlg = makeDialog("crm-deal", true);
    var orig = d ? C.byId(data.deals, d.id) : null;
    var x = d ? Object.assign({}, d) : { cust: custId || prefs.sel || "", stage: C.stages(data)[0].id, val: 0 };
    x.stage = C.stageOf(data, x).id;
    dlg.appendChild(el("h2", "dlg-title", t(orig ? "ed.dealEdit" : "ed.dealNew")));
    var opts = custOptions();
    if (!C.byId(data.cust, x.cust)) x.cust = opts[0][0];
    var cust = field(dlg, t("ed.cust"), selectEl(opts, x.cust));
    var title = field(dlg, t("ed.title"), inp("text", x.title, 120, t("ed.titlePh")));
    var err = errorHint(dlg);
    dlg.appendChild(err);
    var row1 = el("div", "fld-row");
    dlg.appendChild(row1);
    var val = field(row1, t("ed.value", { c: data.prefs.cur }), inp("text", x.val ? (x.val / 100).toLocaleString(LOCALE) : "", 20));
    val.inputMode = "decimal";
    var stage = field(row1, t("ed.stage"), selectEl(C.stages(data).map(function (s) { return [s.id, stageName(s.id)]; }), x.stage));
    var row2 = el("div", "fld-row");
    dlg.appendChild(row2);
    var prob = field(row2, t("ed.prob"), inp("number", typeof x.prob === "number" ? x.prob : "", 3, ""));
    prob.min = 0; prob.max = 100; prob.step = 1;
    var close = field(row2, t("ed.closeDay"), inp("date", x.close || "", 10));
    var whyLbl = el("label", "dlg-lbl", t("ed.why"));
    var why = inp("text", x.why, 200);
    whyLbl.htmlFor = why.id = "crm-why";
    dlg.appendChild(whyLbl);
    dlg.appendChild(why);
    function syncStage() {
      prob.placeholder = t("ed.probPh", { p: stageObj(stage.value).prob });
      var lost = stage.value === "lost";
      whyLbl.hidden = !lost; why.hidden = !lost;
    }
    stage.addEventListener("change", syncStage);
    syncStage();
    var note = field(dlg, t("ed.notes"), area(x.note, 2000));
    // Saved deals: hand it to Invoices (won) or Quote (open or won)
    var oc = orig ? C.byId(data.cust, orig.cust) : null;
    if (oc && (canInvoice() || canQuote())) {
      var links = el("div", "c-actions deal-docs");
      if (canInvoice() && orig.stage === "won") links.appendChild(txtBtn("doc", t("deal.inv"), function () { dlg.close(); newInvoice(oc, orig); }));
      if (canQuote() && orig.stage !== "lost") links.appendChild(txtBtn("doc", t("deal.quote"), function () { dlg.close(); newQuote(oc, orig); }));
      if (links.childNodes.length) dlg.appendChild(links);
    }

    function save() {
      var tt = C.cleanText(title.value, 120);
      if (!tt) { err.textContent = t("ed.titleReq"); err.hidden = false; title.focus(); return; }
      var cents = val.value.trim() ? C.parseMoney(val.value) : 0;
      if (cents === null) { err.textContent = t("ed.valBad"); err.hidden = false; val.focus(); return; }
      var pv = prob.value.trim() === "" ? null : Math.round(Number(prob.value));
      var row = Object.assign({}, orig || { id: C.newId(Date.now()), ct: Date.now() }, {
        cust: cust.value, title: tt, val: cents, stage: stage.value, close: close.value || "",
        why: stage.value === "lost" ? why.value : "", note: note.value
      });
      if (pv === null || !(pv >= 0 && pv <= 100)) delete row.prob; else row.prob = pv;
      if (!row.close) delete row.close;
      var closed = row.stage === "won" || row.stage === "lost";
      if (closed && (!orig || orig.stage !== row.stage || !orig.cd)) row.cd = todayYmd();
      if (!closed) delete row.cd;
      dlg.close();
      upsert("deals", row);
    }
    actions(dlg, save, orig ? function () {
      dlg.close();
      removeRow("deals", orig.id);
    } : null);
    showDialog(dlg);
    if (lostMode) why.focus(); else if (orig) title.focus(); else title.focus();
  }

  // ----- Contact log -----
  function logEditor(a, custId, pre) {
    if (!a && !custId && needCustomer()) return;
    var dlg = makeDialog("crm-log", true);
    var x = a ? Object.assign({}, a) : { cust: custId || prefs.sel || "", k: (pre && pre.k) || "call", at: (pre && pre.at) || Date.now(),
                                         text: (pre && pre.text) || "", deal: (pre && pre.deal) || "", who: (pre && pre.who) || "" };
    dlg.appendChild(el("h2", "dlg-title", t(a ? "ed.logEdit" : "ed.logNew")));
    var opts = custOptions();
    if (!C.byId(data.cust, x.cust)) x.cust = opts[0][0];
    var cust = field(dlg, t("ed.cust"), selectEl(opts, x.cust));
    dlg.appendChild(el("span", "dlg-lbl", t("ed.kind")));
    var kind = seg(C.ACT_KINDS.map(function (k) { return [k, t("k." + k)]; }), x.k);
    dlg.appendChild(kind);
    var when = new Date(x.at);
    var row = el("div", "fld-row");
    dlg.appendChild(row);
    var date = field(row, t("ed.date"), inp("date", C.ymdOf(x.at), 10));
    var time = field(row, t("ed.time"), inp("time", pad(when.getHours()) + ":" + pad(when.getMinutes()), 5));
    var who = field(dlg, t("ed.who"), el("select"));
    var deal = field(dlg, t("ed.deal"), el("select"));
    function fillFor(cid) {
      var c = C.byId(data.cust, cid);
      who.innerHTML = "";
      var o0 = el("option", "", t("ed.whoNone")); o0.value = ""; who.appendChild(o0);
      var names = (c && c.people || []).map(function (p) { return personView(p).name; });
      if (x.who && names.indexOf(x.who) < 0) names.unshift(x.who);
      names.forEach(function (n) { var o = el("option", "", n); o.value = n; who.appendChild(o); });
      who.value = x.who || "";
      deal.innerHTML = "";
      var d0 = el("option", "", t("ed.dealNone")); d0.value = ""; deal.appendChild(d0);
      data.deals.filter(function (d) { return d.cust === cid && (C.isOpen(d) || d.id === x.deal); }).forEach(function (d) {
        var o = el("option", "", d.title); o.value = d.id; deal.appendChild(o);
      });
      deal.value = C.byId(data.deals, x.deal) && C.byId(data.deals, x.deal).cust === cid ? x.deal : "";
    }
    cust.addEventListener("change", function () { x.who = ""; x.deal = ""; fillFor(cust.value); });
    fillFor(x.cust);
    var text = field(dlg, t("ed.text"), area(x.text, 2000));
    var next = null, nextText = null;
    if (!a) {
      dlg.appendChild(el("span", "dlg-lbl", t("ed.next")));
      next = seg([["0", t("ed.nextNone")], ["3", t("ed.next3")], ["7", t("ed.next7")], ["14", t("ed.next14")]], "0", function (v) {
        nextText.hidden = v === "0";
      });
      dlg.appendChild(next);
      nextText = inp("text", "", 300, t("ed.fupPh"));
      nextText.setAttribute("aria-label", t("ed.fupText"));
      nextText.style.marginTop = "6px";
      nextText.hidden = true;
      dlg.appendChild(nextText);
    }

    function save() {
      var at = Date.now();
      if (C.isYmd(date.value)) {
        var p = date.value.split("-"), hm = C.HM_RE.test(time.value) ? time.value.split(":") : ["12", "00"];
        at = new Date(+p[0], +p[1] - 1, +p[2], +hm[0], +hm[1]).getTime();
      }
      var r = Object.assign({}, a || { id: C.newId(Date.now()) }, {
        cust: cust.value, k: kind.value(), at: at, text: text.value, who: who.value, deal: deal.value
      });
      if (!r.deal) delete r.deal;
      if (!r.who) delete r.who;
      dlg.close();
      var saved = upsert("acts", r);
      if (saved && next && next.value() !== "0") {
        var nt = C.cleanText(nextText.value, 300) || t("ed.nextText");
        var f = { id: C.newId(Date.now()), cust: r.cust, d: C.addDays(todayYmd(), +next.value()), text: nt };
        if (r.deal) f.deal = r.deal;
        upsert("fups", f);
      }
      if (saved && !a) showToast(t("toast.logged"));
    }
    actions(dlg, save, a ? function () { dlg.close(); removeRow("acts", a.id); } : null);
    showDialog(dlg);
    text.focus();
  }

  // ----- Follow-up -----
  function fupEditor(f, custId) {
    if (!f && !custId && needCustomer()) return;
    var dlg = makeDialog("crm-fup", true);
    var x = f ? Object.assign({}, f) : { cust: custId || prefs.sel || "", d: C.addDays(todayYmd(), 1), text: "" };
    dlg.appendChild(el("h2", "dlg-title", t(f ? "ed.fupEdit" : "ed.fupNew")));
    var opts = custOptions();
    if (!C.byId(data.cust, x.cust)) x.cust = opts[0][0];
    var cust = field(dlg, t("ed.cust"), selectEl(opts, x.cust));
    var text = field(dlg, t("ed.fupText"), inp("text", x.text, 300, t("ed.fupPh")));
    var err = errorHint(dlg);
    dlg.appendChild(err);
    var row = el("div", "fld-row");
    dlg.appendChild(row);
    var date = field(row, t("ed.date"), inp("date", x.d, 10));
    var time = field(row, t("ed.timeOpt"), inp("time", x.t || "", 5));
    var deal = field(dlg, t("ed.deal"), el("select"));
    function fillDeals(cid) {
      deal.innerHTML = "";
      var d0 = el("option", "", t("ed.dealNone")); d0.value = ""; deal.appendChild(d0);
      data.deals.filter(function (d) { return d.cust === cid && (C.isOpen(d) || d.id === x.deal); }).forEach(function (d) {
        var o = el("option", "", d.title); o.value = d.id; deal.appendChild(o);
      });
      deal.value = x.deal && C.byId(data.deals, x.deal) && C.byId(data.deals, x.deal).cust === cid ? x.deal : "";
    }
    cust.addEventListener("change", function () { x.deal = ""; fillDeals(cust.value); });
    fillDeals(x.cust);
    var doneRow = null, done = null;
    if (f) {
      doneRow = el("label", "check-row");
      done = el("input"); done.type = "checkbox"; done.checked = !!f.done;
      doneRow.appendChild(done); doneRow.appendChild(el("span", "", t("ed.fupDone")));
      dlg.appendChild(doneRow);
    }
    if (f && window.OrosCrmRs && window.OrosCrmRs.pfKind(f.id) === "fup") {
      var pv = el("button", "link-btn", t("pf.view"));
      pv.type = "button";
      pv.style.marginTop = "8px";
      pv.addEventListener("click", function () { pfView(f.id); });
      dlg.appendChild(pv);
    }
    if (f && canTodo()) {
      var td = el("button", "link-btn", t("ag.todo"));
      td.type = "button";
      td.style.marginTop = "8px";
      td.addEventListener("click", function () { sendToTodo(f); });
      dlg.appendChild(td);
    }

    function save() {
      var tx = C.cleanText(text.value, 300);
      if (!tx) { err.textContent = t("ed.textReq"); err.hidden = false; text.focus(); return; }
      var r = Object.assign({}, f || { id: C.newId(Date.now()) }, {
        cust: cust.value, text: tx, d: C.isYmd(date.value) ? date.value : todayYmd(),
        t: C.HM_RE.test(time.value) ? time.value : "", deal: deal.value
      });
      if (!r.t) delete r.t;
      if (!r.deal) delete r.deal;
      var nowDone = false;
      if (done) {
        if (done.checked && !r.done) { r.done = todayYmd(); nowDone = true; }
        if (!done.checked) delete r.done;
      }
      dlg.close();
      upsert("fups", r);
      if (nowDone && window.OrosCrmRs && window.OrosCrmRs.pfKind(r.id) === "fup") pfAnswer(r.id);
    }
    actions(dlg, save, f ? function () { dlg.close(); removeRow("fups", f.id); } : null);
    showDialog(dlg);
    text.focus();
  }

  // ---------- 11. Settings, tags, export / import ----------
  function settings() {
    var dlg = makeDialog("crm-settings", true);
    dlg.appendChild(el("h2", "dlg-title", t("set.title")));
    var cur = field(dlg, t("set.cur"), selectEl(C.CURRENCIES.map(function (c) { return [c, c]; }), data.prefs.cur));
    var forget = field(dlg, t("set.forget"), selectEl([14, 30, 60, 90, 180].map(function (n) {
      return [String(n), t("set.days", { n: n })];
    }), String(data.prefs.forget)));
    if (!forget.value) forget.value = "30";
    function savePrefsData() {
      var p = { pm: stamp({ m: data.prefs.pm }), cur: cur.value, forget: +forget.value };
      data.prefs = C.normPrefs(p);
      commit();
    }
    cur.addEventListener("change", savePrefsData);
    forget.addEventListener("change", savePrefsData);

    ctrSettings(dlg);
    var list = el("div", "sheet-list");
    list.style.marginTop = "16px";
    list.appendChild(button(t("set.stages"), "sheet-btn", stagesEditor));
    list.appendChild(button(t("set.tags"), "sheet-btn", function () { tagManager(null); }));
    list.appendChild(button(t("set.import"), "sheet-btn", function () { dlg.close(); importCsv(); }));
    list.appendChild(button(t("en.all"), "sheet-btn", function () { dlg.close(); enrichOpen(data.cust); }));
    if (LK) list.appendChild(button(t("set.match"), "sheet-btn", function () { dlg.close(); loadCores(matchDialog); }));
    if (PL && PL.has()) list.appendChild(button(PL.label(), "sheet-btn", function () { dlg.close(); PL.open(); }));
    if (WF) list.appendChild(button(WF.label(), "sheet-btn", function () { dlg.close(); WF.open(); }));
    list.appendChild(button(t("set.export"), "sheet-btn", exportCsv));
    if (canSheet()) list.appendChild(button(t("set.sheet"), "sheet-btn", function () { dlg.close(); openInSheet(); }));
    list.appendChild(button(t("set.backup"), "sheet-btn", exportJson));
    list.appendChild(button(t("set.restore"), "sheet-btn", function () { dlg.close(); importJson(); }));
    // .oroscrm: Save keeps the dialog open (like Export CSV); Open and
    // the folder close it first, since they change the data
    if (recFile) {
      [["crm-osave", "set.osave", false, function () { recFile.save(); }],
       ["crm-oopen", "set.oopen", true, function () { recFile.open(); }],
       ["crm-ofolder", "set.ofolder", true, function () { recFile.openFolder(); }]].forEach(function (o) {
        var b = button(t(o[1]), "sheet-btn", function () { if (o[2]) dlg.close(); o[3](); });
        b.id = o[0];
        list.appendChild(b);
      });
    }
    dlg.appendChild(list);
    dlg.appendChild(el("p", "hint", t("set.restoreHint")));
    var raw = "";
    try { raw = localStorage.getItem(STORAGE_KEY) || ""; } catch (e) {}
    dlg.appendChild(el("p", "usage", t("set.usage", { kb: Math.max(1, Math.round(raw.length * 2 / 1024)) })));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "primary", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // ----- Pipeline stages -----
  // The open stages in board order: rename, default probability, up /
  // down, hide (built-in) or delete (own), only when no deal is in it.
  // Won and Lost stay fixed. Every change is one "stg" record (LWW).
  function stagesEditor() {
    var dlg = makeDialog("crm-stages");
    dlg.appendChild(el("h2", "dlg-title", t("stg.title")));
    dlg.appendChild(el("p", "hint", t("stg.hint")));
    var box = el("div", "rows");
    dlg.appendChild(box);
    var hid = el("div", "stg-hidden");
    dlg.appendChild(hid);
    function write(id, patch) {
      var row = Object.assign({}, C.byId(data.stg, id) || { id: id }, patch);
      if (!row.off) delete row.off;
      return upsert("stg", row);
    }
    function inStage(id) {
      return data.deals.filter(function (d) { return C.stageOf(data, d).id === id; }).length;
    }
    function draw() {
      box.innerHTML = "";
      hid.innerHTML = "";
      var open = C.stages(data).filter(function (x) { return x.open; });
      function move(i, j) {
        var ids = open.map(function (x) { return x.id; });
        var a = ids[i]; ids[i] = ids[j]; ids[j] = a;
        ids.forEach(function (id, k) {
          var want = (k + 1) * 10, sx = open.filter(function (x) { return x.id === id; })[0];
          if (sx.pos !== want) write(id, { pos: want });
        });
        draw();
      }
      open.forEach(function (sx, i) {
        var label = sx.name || t("stage." + sx.id);
        var r = el("div", "stg-row");
        var nm = inp("text", sx.name, 30, sx.own ? "" : t("stage." + sx.id));
        nm.setAttribute("aria-label", t("stg.name"));
        nm.addEventListener("change", function () {
          var v = C.cleanText(nm.value, 30);
          if ((sx.own && !v) || v === sx.name) { draw(); return; }
          write(sx.id, { name: v });
          draw();
        });
        r.appendChild(nm);
        var pr = inp("number", String(sx.prob), 3, "");
        pr.min = 0; pr.max = 100; pr.step = 1;
        pr.classList.add("stg-prob");
        pr.setAttribute("aria-label", t("stg.prob"));
        pr.addEventListener("change", function () {
          var v = Math.round(Number(pr.value));
          if (pr.value.trim() !== "" && v >= 0 && v <= 100 && v !== sx.prob) write(sx.id, { prob: v });
          draw();
        });
        r.appendChild(pr);
        var up = iconBtn("up", t("stg.up"), function () { move(i, i - 1); }, "mini");
        up.disabled = i === 0;
        r.appendChild(up);
        var dn = iconBtn("down", t("stg.down"), function () { move(i, i + 1); }, "mini");
        dn.disabled = i === open.length - 1;
        r.appendChild(dn);
        r.appendChild(iconBtn("x", t(sx.own ? "stg.del" : "stg.hide") + ": " + label, function () {
          var n = inStage(sx.id);
          if (n) { showToast(t("stg.notEmpty", { name: label, n: n })); return; }
          if (open.length < 2) { showToast(t("stg.last")); return; }
          if (sx.own) removeRow("stg", sx.id, t("stg.deleted", { name: label }));
          else if (write(sx.id, { off: 1 })) undoToast(t("stg.hidden", { name: label }), function () { write(sx.id, { off: 0 }); });
          draw();
        }, "mini"));
        box.appendChild(r);
      });
      var hidden = C.OPEN_STAGES.filter(function (id) { var r = C.byId(data.stg, id); return r && r.off; });
      if (hidden.length) {
        hid.appendChild(el("div", "dlg-lbl", t("stg.hiddenHead")));
        hidden.forEach(function (id) {
          var r = C.byId(data.stg, id);
          hid.appendChild(button(t("stg.show", { name: r.name || t("stage." + id) }), "", function () {
            if (open.length >= C.LIMITS.openStages) { showToast(t("stg.max", { n: C.LIMITS.openStages })); return; }
            write(id, { off: 0 });
            draw();
          }));
        });
      }
      addRow.hidden = open.length >= C.LIMITS.openStages;
      maxNote.hidden = !addRow.hidden;
    }
    var addRow = el("div", "list-tools");
    addRow.style.marginTop = "12px";
    var nn = inp("text", "", 30, t("stg.newPh"));
    nn.setAttribute("aria-label", t("stg.newPh"));
    addRow.appendChild(nn);
    var ab = button(t("stg.add"), "primary", function () {
      var v = C.cleanText(nn.value, 30);
      if (!v) { nn.focus(); return; }
      var open = C.stages(data).filter(function (x) { return x.open; });
      if (open.length >= C.LIMITS.openStages) return;
      var pos = open.reduce(function (mx, x) { return Math.max(mx, x.pos); }, 0) + 10;
      upsert("stg", { id: C.newId(Date.now()), name: v, prob: 50, pos: pos });
      nn.value = "";
      draw();
      nn.focus();
    });
    ab.style.flex = "0 0 auto";
    addRow.appendChild(ab);
    nn.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); ab.click(); } });
    dlg.appendChild(addRow);
    var maxNote = el("p", "hint", t("stg.max", { n: C.LIMITS.openStages }));
    dlg.appendChild(maxNote);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    draw();
    showDialog(dlg);
  }

  function tagManager(onDone) {
    var dlg = makeDialog("crm-tags");
    dlg.appendChild(el("h2", "dlg-title", t("tags.title")));
    var box = el("div", "rows");
    dlg.appendChild(box);
    function draw() {
      box.innerHTML = "";
      if (!data.tags.length) box.appendChild(el("p", "hint", t("tags.none")));
      data.tags.slice().sort(function (a, b) { return a.name.localeCompare(b.name, LOCALE); }).forEach(function (tg) {
        var r = el("div", "ag-row");
        var dot = el("button", "col-btn");
        dot.type = "button";
        dot.style.background = COLORS[tg.col];
        dot.setAttribute("aria-label", tg.name);
        dot.addEventListener("click", function () {
          upsert("tags", Object.assign({}, tg, { col: (tg.col + 1) % COLORS.length }));
          draw();
        });
        r.appendChild(dot);
        var nm = inp("text", tg.name, 30);
        nm.setAttribute("aria-label", tg.name);
        nm.addEventListener("change", function () {
          var v = C.cleanText(nm.value, 30);
          if (v && v !== tg.name) upsert("tags", Object.assign({}, tg, { name: v }));
          draw();
        });
        r.appendChild(nm);
        r.appendChild(iconBtn("x", t("aria.remove"), function () {
          confirmDialog(t("tags.del", { name: tg.name }), t("ed.delete"), true, function () {
            data.cust.forEach(function (c, i) {
              if (c.tags && c.tags.indexOf(tg.id) >= 0) {
                var r2 = Object.assign({}, c, { tags: c.tags.filter(function (x) { return x !== tg.id; }) });
                r2.m = stamp(c);
                data.cust[i] = r2;
              }
            });
            tomb(tg.id);
            commit();
            draw();
          });
        }, "mini"));
        box.appendChild(r);
      });
    }
    draw();
    var add = el("div", "list-tools");
    add.style.marginTop = "12px";
    var nn = inp("text", "", 30, t("tags.namePh"));
    nn.setAttribute("aria-label", t("tags.new"));
    add.appendChild(nn);
    var ab = button(t("tags.add"), "primary", function () {
      var v = C.cleanText(nn.value, 30);
      if (!v) { nn.focus(); return; }
      if (data.tags.length >= C.LIMITS.tags) return;
      upsert("tags", { id: C.newId(Date.now()), name: v, col: data.tags.length % COLORS.length });
      nn.value = "";
      draw();
      nn.focus();
    });
    ab.style.flex = "0 0 auto";
    add.appendChild(ab);
    nn.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); ab.click(); } });
    dlg.appendChild(add);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    dlg.addEventListener("close", function () { if (onDone) onDone(); });
    showDialog(dlg);
  }

  function dialogHost() {
    try { return (window.parent && window.parent.orosDialog) || window.orosDialog || null; }
    catch (e) { return window.orosDialog || null; }
  }
  function stampName() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function saveBlob(blob, filename, mime, desc, ext) {
    var dlg = dialogHost();
    var acc = {}; acc[mime] = [ext];
    if (dlg && typeof dlg.saveFile === "function") {
      Promise.resolve(dlg.saveFile({ blob: blob, filename: filename, mime: mime, types: [{ description: desc, accept: acc }] }))
        .then(function (r) { if (r && r.ok) showToast(t("toast.exported", { name: r.name || filename })); })
        .catch(function () {});
      return;
    }
    // standalone run (no shell): plain download
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportCsv() {
    var csv = "﻿" + C.csvRows(data, LANG).map(function (r) { return r.map(C.csvCell).join(";"); }).join("\r\n") + "\r\n";
    saveBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "crm-" + stampName() + ".csv", "text/csv", "CSV", ".csv");
  }
  // "Open in Spreadsheet" (Bible BR-S1): the customers CSV as a new
  // sheet in the orOS Spreadsheet, open deals and open value as
  // numbers with a SUM under them. Offered only inside orOS.
  var SHEET_ROWS = 498;   // + heading + SUM row = the Spreadsheet's 500
  function canSheet() { var s = shell(); return !!(s && typeof s.__orosOpenAt === "function"); }
  function openInSheet() {
    var s = shell();
    if (!s || typeof s.__orosOpenAt !== "function") return;
    var rows = C.csvRows(data, LANG), head = rows.shift();
    if (!rows.length) return;
    if (rows.length > SHEET_ROWS) { showToast(t("set.sheetCap", { n: SHEET_ROWS })); rows = rows.slice(0, SHEET_ROWS); }
    rows.forEach(function (r) { r[16] = Number(r[16]); });   // "12.50" → 12.5
    s.__orosOpenAt("spreadsheet", { newSheet: { name: t("app") + " " + stampName(), rows: [head].concat(rows), sum: [15, 16] } });
  }
  function exportJson() {
    var json = JSON.stringify(C.backup(data), null, 1);
    saveBlob(new Blob([json], { type: "application/json" }), "crm-backup-" + stampName() + ".json", "application/json", "JSON", ".json");
  }
  // Standalone fallback only (R33): the shell's orosDialog is used when present.
  function localPick(accept) {
    return new Promise(function (resolve) {
      var i = document.createElement("input");
      i.type = "file"; i.accept = accept;
      i.addEventListener("change", function () { resolve(i.files && i.files[0] ? i.files[0] : null); });
      i.click();
    });
  }
  function importJson() {
    var dlg = dialogHost();
    var pick = dlg && typeof dlg.openFile === "function" ? dlg.openFile(".json,application/json") : localPick(".json,application/json");
    Promise.resolve(pick).then(function (file) {
      if (!file) return;                       // cancel = silent exit
      var fr = new FileReader();
      fr.onload = function () {
        var obj = null;
        try { obj = JSON.parse(String(fr.result)); } catch (e) { obj = null; }
        var merged = obj ? C.restore(data, obj) : null;
        if (!merged) { showToast(t("toast.badFile")); return; }
        data = merged;
        if (commit()) showToast(t("toast.restored"));
      };
      fr.readAsText(file);
    }).catch(function () {});
  }

  // .oroscrm (OBF-4e): every customer, deal, history entry,
  // follow-up, tag and own pipeline stage as one orOS file
  // (../recordpkg.js + package.js). Opening ADDS what this device
  // lacks, with its ids; a record already here (or deleted here) is
  // kept as it is unless "Update with newer versions" is ticked. The
  // file never holds the prefs or the web form (its keys); the merge
  // (core.js) keeps this device's own. The result goes through commit
  // (so sync carries it); Undo tombstones the added records the way
  // removeRow does (a customer's tomb also hides its deals etc.).
  var RP = window.OrosRecordPkg || null, CPK = window.OrosCrmPackage || null;
  var recFile = RP && CPK && window.OrosBundle ? RP.ui(CPK.DESC, {
    lang: function () { return LANG === "el" ? "el" : "en"; },
    get: function () { return C.norm(data); },
    title: function () { return t("app"); },
    set: function (next) {
      var n = C.norm(next);
      if (!n || !Array.isArray(n.cust)) return;
      n.prefs = data.prefs;            // settings and the web form stay this device's
      if (data.wf) n.wf = data.wf; else delete n.wf;
      data = n;
      commit();
    },
    deleteIds: function (ids) {
      var any = false;
      ids.forEach(function (id) {
        var k = CPK.kindOf(id, data);
        if (!k || !C.ID_RE.test(id)) return;
        data.tombs[id] = stamp(C.byId(data[k], id));    // after its m, even a clamped future one
        any = true;
      });
      if (any) commit();
    },
    toast: function (text, undo) {
      if (undo) undoToast(text, undo);
      else showToast(text);
    }
  }) : null;

  // CSV of customers from another program: preview, then one write
  // (Undo removes them all again).
  function importCsv() {
    var dlg = dialogHost(), acc = ".csv,text/csv,.txt,text/plain";
    var pick = dlg && typeof dlg.openFile === "function" ? dlg.openFile(acc) : localPick(acc);
    Promise.resolve(pick).then(function (file) {
      if (!file) return;
      var fr = new FileReader();
      fr.onload = function () {
        var r = C.csvImport(data, String(fr.result || ""), Date.now());
        if (!r) { showToast(t("imp.bad")); return; }
        importPreview(r);
      };
      fr.readAsText(file);
    }).catch(function () {});
  }
  function importPreview(r) {
    var dlg = makeDialog("crm-import", true);
    dlg.appendChild(el("h2", "dlg-title", t("imp.title")));
    var ul = el("ul", "imp-sum");
    var line = function (key, n) { if (n) ul.appendChild(el("li", "", t(key, { n: n, max: C.LIMITS.cust }))); };
    ul.appendChild(el("li", "", t("imp.new", { n: r.add.length })));
    line("imp.dup", r.dup); line("imp.noName", r.noName); line("imp.over", r.over); line("imp.tags", r.tags.length);
    dlg.appendChild(ul);
    if (r.add.length) {
      var names = r.add.slice(0, 8).map(function (c) { return c.name; }).join(", ");
      if (r.add.length > 8) names += " " + t("imp.more", { n: r.add.length - 8 });
      dlg.appendChild(el("p", "hint", names));
    } else dlg.appendChild(el("p", "hint", t("imp.none")));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.cancel"), "", function () { dlg.close(); }));
    if (r.add.length) acts.appendChild(button(t("imp.go", { n: r.add.length }), "primary", function () {
      dlg.close();
      var ids = [];
      r.tags.forEach(function (tg) { tg = Object.assign({}, tg, { m: stamp(null) }); data.tags.push(tg); ids.push(tg.id); });
      r.add.forEach(function (c) { c = Object.assign({}, c, { m: stamp(null) }); data.cust.push(c); ids.push(c.id); });
      if (!commit()) return;
      undoToast(t("imp.done", { n: r.add.length }), function () {
        ids.forEach(function (id) { tomb(id); });
        commit();
      });
    }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  // Rows from a CRM platform (crm/platforms.js): one write. Undo
  // removes what was added and puts back what was changed.
  var PL = window.OrosCrmPlatforms || null;
  function applyRows(adds, upds, doneText) {
    var added = [], back = [];
    ["cust", "deals", "fups"].forEach(function (k) {
      (adds[k] || []).forEach(function (r) {
        if (C.byId(data[k], r.id)) return;
        var n = Object.assign({}, r, { m: stamp(null) });
        if (data.tombs[n.id]) { if (data.tombs[n.id] >= n.m) n.m = stamp({ m: data.tombs[n.id] }); delete data.tombs[n.id]; }
        data[k].push(n);
        added.push(n.id);
      });
    });
    upds.forEach(function (u) {
      var prev = C.byId(data[u.k], u.row.id);
      if (!prev) return;
      data[u.k][data[u.k].indexOf(prev)] = Object.assign({}, u.row, { m: stamp(prev) });
      back.push({ k: u.k, prev: prev });
    });
    if (!commit()) return false;
    undoToast(doneText, function () {
      added.forEach(function (id) { tomb(id); });
      back.forEach(function (b) {
        var cur = C.byId(data[b.k], b.prev.id);
        var row = Object.assign({}, b.prev, { m: stamp(cur || b.prev) });
        if (cur) data[b.k][data[b.k].indexOf(cur)] = row; else data[b.k].push(row);
      });
      commit();
    });
    return true;
  }
  // Update from online sources (../enrich.js + ../enrichui.js): the
  // customer's own e-mail, phone and website are the keys. A field
  // that is empty is filled; anything else found goes into the note
  // as "Label: value", so nothing the user typed is replaced.
  function enrichRec(c) {
    var names = [c.name, c.alias || ""];
    (c.people || []).forEach(function (p) { if (p.n) names.push(p.n); });
    var shared = {};
    if (c.email) {
      var mail = c.email.trim().toLowerCase();
      if (data.cust.filter(function (x) { return x.email && x.email.trim().toLowerCase() === mail; }).length > 1) shared[mail] = 1;
    }
    return { names: names.filter(Boolean), emails: c.email ? [c.email] : [], phones: c.phone ? [c.phone] : [],
             sites: c.web ? [c.web] : [], shared: shared, kind: c.kind === "person" ? "person" : "org",
             place: [c.addr, c.country].filter(Boolean).join(", "),
             has: { photo: true, birthday: true, job: c.kind !== "person" || !!c.job, org: true, address: !!c.addr, name: true } };
  }
  function enrichApply(picks) {
    var upds = [];
    picks.forEach(function (p) {
      var c = C.byId(data.cust, p.id);
      if (!c) return;
      var r = Object.assign({}, c), extra = [];
      p.list.forEach(function (s) {
        var v = String(s.v);
        if (s.k === "link") { if (!r.web) r.web = v; else if (r.web !== v) extra.push((s.label || t("en.link")) + ": " + v); }
        else if (s.k === "phone") { if (!r.phone) r.phone = v; else extra.push(t("fact.phone") + ": " + v); }
        else if (s.k === "email") { if (!r.email) r.email = v; else extra.push(t("fact.email") + ": " + v); }
        else if (s.k === "address" && !r.addr) r.addr = v;
        else if (s.k === "job" && !r.job) r.job = v;
      });
      extra = extra.filter(function (line) { return (r.note || "").indexOf(line) < 0; });
      if (extra.length) r.note = ((r.note ? r.note + "\n" : "") + extra.join("\n")).slice(0, 2000);
      if (JSON.stringify(r) !== JSON.stringify(c)) upds.push({ k: "cust", row: r });
    });
    if (!upds.length) return 0;
    return applyRows({}, upds, t("en.done", { n: upds.length })) ? upds.length : 0;
  }
  function enrichOpen(custs) {
    var items = custs.filter(function (c) { return c.email || c.phone || c.web; })
      .map(function (c) { return { id: c.id, name: c.name, rec: enrichRec(c) }; });
    if (!items.length) { showToast(t("en.empty")); return; }
    var go = function () {
      window.OrosEnrichUI.open({ lang: LANG === "el" ? "el" : "en", items: items, apply: enrichApply, kinds: ["link", "phone", "email", "address", "job"] });
    };
    if (window.OrosEnrichUI) { go(); return; }
    var s = document.createElement("script");
    s.src = "../enrichui.js";
    s.onload = go;
    s.onerror = function () { showToast(t("en.empty")); };
    document.head.appendChild(s);
  }
  // The web form (crm/webform.js): its dialog, checks and data.wf.
  var WF = window.OrosCrmWebForm || null;
  function initWebForm() {
    if (!WF || typeof WF.init !== "function") { WF = null; return; }
    WF.init({ lang: LANG, el: el, button: button, makeDialog: makeDialog, showDialog: showDialog, field: field, inp: inp,
              seg: seg, confirmDialog: confirmDialog, showToast: showToast, fmtMs: fmtMs, stamp: stamp, commit: commit,
              data: function () { return data; }, emailOf: function (p) { return personView(p).email; } });
  }
  function initPlatforms() {
    if (!PL) return;
    PL.init({ lang: LANG, el: el, button: button, makeDialog: makeDialog, showDialog: showDialog,
              field: field, selectEl: selectEl, data: function () { return data; }, apply: applyRows });
  }

  // BR-CRM-MAIL: an email from Mail becomes a prefilled "Email" log
  // entry of the customer with that address (or one of its people).
  // Unknown address: the New customer form, then the log entry.
  function mailToLog(raw) {
    var m = C.mailLog(raw);
    if (!m) return false;
    var text = [m.subject ? t("mail.subj", { s: m.subject }) : "", m.text].filter(Boolean).join("\n\n").slice(0, 2000);
    var c = C.custByEmail(data, m.email, function (p) { return personView(p).email; });
    var open = function (cust) {
      var who = "";
      (cust.people || []).forEach(function (p) {
        var v = personView(p);
        if (!who && String(v.email || "").toLowerCase() === m.email) who = v.name;
      });
      prefs.sel = cust.id; prefs.sub = "hist"; savePrefs();
      setTab("cust");
      logEditor(null, cust.id, { k: "mail", at: m.at || Date.now(), text: text, who: who });
    };
    if (c) { open(c); return true; }
    setTab("cust");
    showToast(t("mail.noCust", { email: m.email }));
    custEditor(null, { fill: { name: m.name, email: m.email }, then: open });
    return true;
  }

  // BR-EV-2: an Automations step (C.autoLog cleans it): the New history
  // entry form prefilled with its customer guessed (the person can
  // change it); nothing is saved before Save.
  function autoLogTo(raw) {
    var n = C.autoLog(raw);
    if (!n) return false;
    if (needCustomer()) return true;
    var c = C.autoLogCust(data, n, function (p) { return personView(p).email; });
    var cid = c ? c.id : (C.byId(data.cust, prefs.sel) ? prefs.sel : data.cust[0].id);
    prefs.sel = cid; prefs.sub = "hist"; savePrefs();
    setTab("cust");
    logEditor(null, cid, { k: n.k, at: Date.now(), text: n.text });
    return true;
  }

  // Assistant entry card (BR-W8-6): the New customer form prefilled
  // (C.asNewCust clamps it); nothing is saved before Save. An email a
  // customer already has → that customer instead.
  function asNewCust(raw) {
    var n = C.asNewCust(raw);
    if (!n) return false;
    var c = n.email ? C.custByEmail(data, n.email, function (p) { return personView(p).email; }) : null;
    if (c) {
      prefs.sel = c.id; prefs.sub = "hist"; savePrefs();
      setTab("cust");
      return true;
    }
    if (n.who) n.note = (t("ed.asNewWho", { name: n.who }) + (n.note ? "\n" + n.note : "")).slice(0, 2000);
    delete n.who;
    setTab("cust");
    custEditor(null, { fill: n });
    return true;
  }

  // ---------- 12. Dialogs + toasts ----------
  function button(label, cls, fn) {
    var b = el("button", "dlg-btn" + (cls ? " " + cls : ""), label);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function makeDialog(id, wide) {
    var stale = document.getElementById(id);
    if (stale) { try { stale.close(); } catch (e) {} stale.remove(); }
    var dlg = document.createElement("dialog");
    dlg.id = id;
    dlg.className = "pc-dlg" + (wide ? " wide" : "");
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () {
      parkToast();
      setTimeout(function () { dlg.remove(); }, 0);
    });
    return dlg;
  }
  function showDialog(dlg) {
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function confirmDialog(msg, yes, danger, onYes) {
    var dlg = makeDialog("crm-confirm");
    dlg.appendChild(el("p", "confirm-msg", msg));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(yes, danger ? "danger-fill" : "primary", function () { dlg.close(); onYes(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
    acts.lastChild.focus();
  }

  function showToast(text) {
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" &&
          n.transient({ ns: "crm", title: String(text) })) return;
    } catch (e) {}
    localToast(text, null);
  }
  // Undo / action toasts stay local (the closure never leaves the frame), 8 s.
  function undoToast(text, onUndo) { localToast(text, [[t("toast.undo"), onUndo]]); }
  function actionToast(text, label, fn, onUndo) {
    var acts = [[label, fn]];
    if (onUndo) acts.push([t("toast.undo"), onUndo]);
    localToast(text, acts);
  }
  var toastTimer = null;
  function localToast(text, acts) {
    var box = $("toast");
    if (!box) return;
    hostToast();
    box.innerHTML = "";
    box.classList.remove("show");
    box.appendChild(el("span", "", text));
    (acts || []).forEach(function (a) {
      var b = el("button", "", a[0]);
      b.type = "button";
      b.addEventListener("click", function () {
        box.classList.remove("show");
        clearTimeout(toastTimer);
        a[1]();
      }, { once: true });
      box.appendChild(b);
    });
    void box.offsetWidth;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); box.innerHTML = ""; }, acts && acts.length ? 8000 : 4000);
    live(text);
  }
  function hostToast() {
    var box = $("toast"), d = document.querySelector("dialog[open]");
    if (box && d && box.parentNode !== d) d.appendChild(box);
  }
  function parkToast() {
    var box = $("toast");
    if (box && box.parentNode !== document.body) document.body.appendChild(box);
  }
  function live(msg) {
    var n = $("live");
    if (!n) return;
    n.textContent = "";
    setTimeout(function () { n.textContent = msg; }, 30);
  }

  // ---------- 13. Keyboard (Contract Β) + deep link ----------
  function wireKeyboard() {
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts &&
            typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
  }

  // Deep link from the shell (window.__orosOpenAt("crm", target)):
  // { cust } opens the customer, { deal } its editor, { fup } the
  // follow-up's editor (inbox reminders, search), { act } the history
  // entry. A dialog open (maybe with unsaved edits) wins: no-op.
  function openTarget(x) {
    // "Open with" an .oroscrm file (fileopen.js): { openFile: { token } },
    // the File taken once with window.parent.__orosTakeFile(token)
    if (x && typeof x === "object" && x.openFile) { if (recFile) recFile.openTarget(x.openFile); return !!recFile; }
    if (!x || typeof x !== "object" || document.querySelector("dialog[open]")) return false;
    var id = function (v) { return typeof v === "string" && C.ID_RE.test(v) ? v : ""; };
    // "Send to an app" (BR-SEND): { logNote: { text ≤ 2000 } } opens a
    // new history entry of kind Note with that text; the customer is
    // picked in the window (the open one first); nothing is saved
    // before Save.
    if (x.logNote && typeof x.logNote === "object" && typeof x.logNote.text === "string" && x.logNote.text.trim()) {
      logEditor(null, prefs.sel || "", { k: "note", text: x.logNote.text.slice(0, 2000) });
      return true;
    }
    // Today's "Done" tick: the same code as the Agenda's tick (Undo,
    // "Log it"); a follow-up already done or gone only shows a note.
    if (x.done && typeof x.done === "object") {
      var df = id(x.done.fup) ? C.byId(data.fups, x.done.fup) : null;
      if (!df || df.done) { showToast(t(df ? "toast.already" : "toast.gone")); return false; }
      prefs.sel = df.cust; prefs.sub = "fups"; savePrefs();
      setTab("agenda");
      doneFup(df);
      return true;
    }
    if (x.log) return mailToLog(x.log);
    if (x.autoLog) return autoLogTo(x.autoLog);
    if (x.asNew) return asNewCust(x.asNew);
    // Single app icon shortcut: an empty New customer form.
    if (x.newCust) { setTab("cust"); custEditor(null, {}); return true; }
    // 1.10: { ctr } a contract's quick actions (Publishing, Calendar,
    // Today, Kanban, search), { ctrs: filter | "rights" } the Contracts tab
    // RS-PROD: { prod: 1 } the Production stage window (Kanban's chip)
    if (x.prod) { setTab("ctr"); prodDialog(); return true; }
    if (x.ctrs !== undefined) {
      if (CTR_FILTERS.indexOf(x.ctrs) >= 0 || x.ctrs === "rights") prefs.cf = x.ctrs;
      savePrefs();
      setTab("ctr");
      return true;
    }
    if (x.ctr !== undefined) {
      var kc = id(x.ctr) ? C.byId(data.ctr || [], x.ctr) : null;
      if (!kc || !C.byId(data.cust, kc.cust)) { showToast(t("toast.gone")); return false; }
      setTab("ctr");
      ctrQuick(kc, typeof x["do"] === "string" ? x["do"] : "");
      return true;
    }
    var c = id(x.cust) ? C.byId(data.cust, x.cust) : null;
    var d = id(x.deal) ? C.byId(data.deals, x.deal) : null;
    var f = id(x.fup) ? C.byId(data.fups, x.fup) : null;
    var a = id(x.act) ? C.byId(data.acts, x.act) : null;
    if (!c && !d && !f && !a) {
      if (x.cust || x.deal || x.fup || x.act) showToast(t("toast.gone"));
      return false;
    }
    var cid = c ? c.id : (d ? d.cust : (f ? f.cust : a.cust));
    prefs.sel = cid;
    if (d) prefs.sub = "deals"; else if (f) prefs.sub = "fups"; else if (a) prefs.sub = "hist";
    savePrefs();
    setTab("cust");
    if (d) dealEditor(d, d.cust);
    else if (f) fupEditor(f, f.cust);
    else if (a) logEditor(a, a.cust);
    return true;
  }
  window.__orosOpenAt = openTarget;
  function takeTarget() {
    try {
      var p = window.parent;
      if (p && p !== window && typeof p.__orosTakeTarget === "function") openTarget(p.__orosTakeTarget("crm"));
    } catch (e) {}
  }

  // ---------- 14. Sync slice + palette ----------
  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim",
                  "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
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
      new MutationObserver(inheritPalette).observe(
        window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] }
      );
    } catch (e) { /* standalone */ }
  }

  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }
  function mergeFn(a, b) { return C.merge(a, b); }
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
    api.registerSlice("crm", sliceGet, sliceSet, STORAGE_KEY, mergeFn);
  }
  function sliceGet() { return C.norm(data); }   // canonical copy (R26)
  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.cust)) return;
    var before = JSON.stringify(data);
    window.__orosSyncApi._suppress = true;   // R6: a pull never marks dirty
    try {
      data = C.norm(incoming);
      saved = JSON.stringify(data);
      localStorage.setItem(STORAGE_KEY, saved);
    } catch (e) {
    } finally {
      window.__orosSyncApi._suppress = false;
    }
    if (JSON.stringify(data) === before) return;
    if (!document.querySelector("dialog[open]")) render();
    else renderBadge();
  }

  // CT-CRM: the shell wrote the stored copy (a linked contact changed):
  // adopt it now, so the next save or push can't put the old one back.
  window.__orosDataReload = function () {
    var before = JSON.stringify(data);
    load();
    if (JSON.stringify(data) === before) return;
    if (!document.querySelector("dialog[open]")) render();
    else renderBadge();
  };

  // ---------- 15. Wiring & boot ----------
  var TABS = ["cust", "pipe", "agenda", "ctr", "dash"];
  function setTab(tab) {
    prefs.tab = TABS.indexOf(tab) >= 0 ? tab : "cust";
    savePrefs();
    render();
  }
  function renderBadge() {
    var ag = C.agenda(data, todayYmd(), 0);
    tabBadge("tab-agenda", ag.late.length + ag.today.length);
    tabBadge("tab-ctr", C.ctrAll(data, todayYmd(), "needs").length);
  }
  function tabBadge(id, n) {
    var tb = $(id);
    var b = tb.querySelector(".badge");
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = el("span", "badge"); tb.appendChild(b); }
    b.textContent = n > 99 ? "99+" : String(n);
    b.setAttribute("aria-label", String(n));
  }
  var renderedDay = null;
  function render() {
    renderedDay = todayYmd();
    TABS.forEach(function (v) {
      var on = v === prefs.tab;
      $("view-" + v).hidden = !on;
      var b = $("tab-" + v);
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    renderBadge();
    if (prefs.tab === "cust") renderCustomers();
    else if (prefs.tab === "pipe") renderPipeline();
    else if (prefs.tab === "agenda") renderAgenda();
    else if (prefs.tab === "ctr") renderCtrs();
    else renderDash();
  }

  function addMenu() {
    if (prefs.tab === "pipe") { dealEditor(null, ""); return; }
    if (prefs.tab === "agenda") { fupEditor(null, ""); return; }
    if (prefs.tab === "cust" && !prefs.sel) { custEditor(null); return; }
    var dlg = makeDialog("crm-add");
    dlg.appendChild(el("h2", "dlg-title", t("btn.add")));
    var list = el("div", "sheet-list");
    function item(icon, label, fn) {
      var b = button("", "sheet-btn", function () { dlg.close(); fn(); });
      b.innerHTML = UI[icon];
      b.appendChild(el("span", "", label));
      list.appendChild(b);
    }
    var sel = prefs.tab === "cust" ? prefs.sel : "";
    item("users", t("add.cust"), function () { custEditor(null); });
    if (data.cust.length) {
      item("log", t("add.log"), function () { logEditor(null, sel); });
      item("clock", t("add.fup"), function () { fupEditor(null, sel); });
      item("deal", t("add.deal"), function () { dealEditor(null, sel); });
    }
    dlg.appendChild(list);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ed.cancel"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    showDialog(dlg);
  }

  function applyI18n() {
    document.documentElement.lang = LANG;
    $("app-title").textContent = t("app");
    TABS.forEach(function (v) {
      var b = $("tab-" + v);
      b.innerHTML = UI[TAB_ICON[v]];   // constant SVG
      b.appendChild(el("span", "lbl", t("tab." + v)));
    });
    var sb = $("settings-btn");
    sb.innerHTML = UI.gear;
    sb.setAttribute("aria-label", t("btn.settings"));
    sb.title = t("btn.settings");
    var ab = $("add-btn");
    ab.innerHTML = UI.plus + "<span></span>";
    ab.lastChild.textContent = t("btn.add");
    ab.setAttribute("aria-label", t("btn.add"));
    ab.title = t("btn.add");
    $("cust-q").placeholder = t("q.ph");
    $("cust-q").setAttribute("aria-label", t("q.ph"));
    var sort = $("cust-sort");
    sort.innerHTML = "";
    ["name", "last", "next", "value"].forEach(function (s) {
      var o = el("option", "", t("sort." + s)); o.value = s; sort.appendChild(o);
    });
    sort.value = prefs.sort;
    sort.setAttribute("aria-label", t("sort." + prefs.sort));
    document.title = t("app") + " · orOS";
  }

  function wire() {
    TABS.forEach(function (v) { $("tab-" + v).addEventListener("click", function () { setTab(v); }); });
    $("tabbar").addEventListener("keydown", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      var i = TABS.indexOf(prefs.tab) + (e.key === "ArrowRight" ? 1 : -1);
      setTab(TABS[(i + TABS.length) % TABS.length]);
      $("tab-" + prefs.tab).focus();
    });
    $("add-btn").addEventListener("click", addMenu);
    $("settings-btn").addEventListener("click", settings);
    var qt = null;
    $("cust-q").addEventListener("input", function () { clearTimeout(qt); qt = setTimeout(renderCustomers, 120); });
    $("cust-sort").addEventListener("change", function () { prefs.sort = this.value; savePrefs(); renderCustomers(); });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") savePrefsNow();
      else {
        if (renderedDay !== todayYmd() && !document.querySelector("dialog[open]")) render();
        if (WF) WF.auto();
        pullRequests(false);
      }
    });
    // Contacts edited in another frame/tab: people lines are live
    window.addEventListener("storage", function (e) {
      if (e.key === KANBAN_KEY || e.key === PUB_KEY) prodChanged();   // RS-PROD: the board or a release day changed
      if (document.querySelector("dialog[open]")) return;
      if ([CONTACTS_KEY, INV_KEY, QUOTE_KEY, STOCK_KEY, TS_KEY, PUB_KEY].indexOf(e.key) >= 0 && prefs.tab === "cust") renderDetail();
      else if (e.key === INV_KEY && prefs.tab === "dash") renderDash();
    });
    setInterval(function () {
      if (document.visibilityState === "hidden") return;
      if (renderedDay !== todayYmd() && !document.querySelector("dialog[open]")) render();
      pullRequests(false);
    }, 60000);
    window.addEventListener("pagehide", savePrefsNow);
    wireKeyboard();
  }

  function boot() {
    if (!C) { document.body.textContent = "CRM: core.js missing"; return; }
    load();
    loadPrefs();
    initPlatforms();
    initWebForm();
    applyI18n();
    wire();
    registerSync();
    inheritPalette();
    watchPalette();
    render();
    healCtrs();
    takeTarget();
    if (WF) WF.auto();
    setTimeout(function () { pullRequests(true); }, 3000);
    console.log("[orOS CRM] v1.4.0 boot OK");
  }

  boot();
})();
