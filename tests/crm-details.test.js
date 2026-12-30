// CD-1: creator details from the Author Portal (Revenue Splitter 1.31.0).
// The allowlist (app and relay copies agree), the requests CRM pulls (ids,
// import plan, answers), what goes where (CRM's cd list, Contacts,
// Newsletter), the masking of hidden values and the prefill items.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../links/core.js");
const C = require("../crm/core.js");
const D = require("../crm/contactsync.js").details;
const MG = require("../contacts/merge.js");
const NC = require("../newsletter/core.js");

let X;
test.before(async () => { X = await import("../relay/ext.js"); });

const RK = "rsc_" + "k".repeat(32);
const prefill = (items, o) => ({ m: "POST", path: "/rs/details", body: Object.assign({ items, overwrite: false, dry_run: true }, o) });
const CASES = [
  [{ m: "GET", path: "/rs/details-requests?state=new" }, ""],
  [{ m: "GET", path: "/rs/details-requests?state=oros" }, ""],
  [{ m: "GET", path: "/rs/details-requests?state=closed" }, ""],
  [{ m: "GET", path: "/rs/details-requests?state=x" }, "query"],
  [{ m: "GET", path: "/rs/details-requests?ben=Anna" }, "query"],
  [{ m: "POST", path: "/rs/details-requests/17", body: { state: "oros" } }, ""],
  [{ m: "POST", path: "/rs/details-requests/17", body: { state: "applied", reply: "Ευχαριστούμε!" } }, ""],
  [{ m: "POST", path: "/rs/details-requests/17", body: { state: "declined", reply: "Λάθος IBAN" } }, ""],
  [{ m: "POST", path: "/rs/details-requests/17", body: { state: "oros", reply: "x" } }, "body"],
  [{ m: "POST", path: "/rs/details-requests/17", body: { state: "done" } }, "body"],
  [{ m: "POST", path: "/rs/details-requests/17", body: { state: "applied", reply: "<b>x</b>" } }, "body"],
  [{ m: "POST", path: "/rs/details-requests/17", body: { state: "applied", reply: "x".repeat(501) } }, "body"],
  [{ m: "POST", path: "/rs/details-requests/a b", body: { state: "oros" } }, "path"],
  [prefill([{ ben: "Άννα Π.", fields: { iban: "GR1601101250000000012300695", newsletter: "yes" } }]), ""],
  [prefill([{ ben: "Άννα Π.", fields: { iban: "GR16" } }], { dry_run: false, overwrite: true }), ""],
  [{ m: "POST", path: "/rs/details", body: { items: [{ ben: "a", fields: { iban: "1" } }] } }, "body"],   // dry_run always said
  [prefill([{ ben: "a", fields: { evil: "1" } }]), "body"],
  [prefill([{ ben: "a", fields: {} }]), "body"],
  [prefill([{ ben: "a", fields: { iban: "" } }]), "body"],
  [prefill([{ ben: "a", fields: { iban: "<x>" } }]), "body"],
  [prefill([{ ben: "a", fields: { iban: 5 } }]), "body"],
  [prefill([{ ben: "a", fields: { iban: "1" }, x: 1 }]), "body"],
  [prefill([{ ben: "a", fields: { iban: "1" } }, { ben: "a", fields: { bank: "x" } }]), "body"],    // one item per name
  [prefill([]), "body"],
  [prefill([{ ben: "a", fields: { iban: "1" } }], { extra: 1 }), "body"],
  [{ m: "GET", path: "/rs/details?ben=%CE%91" }, "path"],                                           // names never in a URL
  [{ m: "GET", path: "/rs/details?keys=1" }, ""],                                                      // filled keys only, no ben
  [{ m: "GET", path: "/rs/details" }, "query"],                                                        // never the values
  [{ m: "GET", path: "/rs/details?keys=0" }, "query"],
  [{ m: "GET", path: "/rs/details?keys=1&keys=1" }, "query"],
  [{ m: "GET", path: "/rs/details?ben=a" }, "query"],
  [{ m: "POST", path: "/rs/details/x", body: { items: [] } }, "path"]
];

test("allowlist: the app and the relay agree on every details route", () => {
  for (const [r, want] of CASES) {
    assert.equal(L.checkReq("woo", r), want, "app " + JSON.stringify(r));
    assert.equal(X.checkExtReq("woo", r), want, "relay " + JSON.stringify(r));
  }
});

test("routes: the details routes go to rs/v1 with only the contracts key", () => {
  const both = { ck: "ck_" + "a".repeat(40), cs: "cs_" + "b".repeat(40), rsk: RK };
  for (const r of [D.REQ_DT_NEW, D.REQ_DT_OROS, D.reqDtMark("17", "applied", "ok"), D.reqPrefill([{ ben: "a", fields: { bank: "b" } }], false, true)]) {
    assert.equal(L.checkReq("woo", r), "", JSON.stringify(r));
    assert.deepEqual(L.keysFor("woo", both, [r]), { rsk: RK });
    assert.equal(L.rsCall("woo", [r]), "all");
  }
  assert.equal(L.apiUrl("woo", "https://shop.example.gr", "/rs/details-requests?state=new"), "https://shop.example.gr/wp-json/rs/v1/details-requests?state=new");
  assert.equal(L.apiUrl("woo", "https://shop.example.gr", "/rs/details"), "https://shop.example.gr/wp-json/rs/v1/details");
  assert.equal(L.rsRoute("woo", "/rs/detailsx"), false);
  // "oros" goes alone; a reply only with applied / declined
  assert.deepEqual(D.reqDtMark("9", "oros", "hi").body, { state: "oros" });
  assert.deepEqual(D.reqDtMark("9", "declined", " <no> ").body, { state: "declined", reply: "no" });
  // a big prefill goes only straight to the shop
  const big = [{ m: "POST", path: "/rs/details", body: { items: [{ ben: "a", fields: { pay_note: "x".repeat(300 * 1024) } }], dry_run: true } }];
  assert.equal(L.relayTooBig("woo", big), true);
});

const REQ = {
  requests: [
    { id: 17, ben: "Άννα Παπά", at: "2026-12-27T10:00:00Z", state: "new", changed: ["iban", "phone_mobile", "street", "bogus"], payment: true,
      note: "Νέα τράπεζα", fields: { iban: "GR16 0110 1250 0000 0001 2300 695", phone_mobile: "6971234567", street: "Αιόλου 10", city: "",
                                     instagram: "@anna.p", birth_date: "1980-03-15", newsletter: "yes", afm: "123456789", bogus: "x", pay_method: "cash" } },
    { id: "bad id", ben: "x" },
    { id: 18, ben: "Κανείς", fields: { bank: "Alpha" } }
  ],
  fields: [{ key: "iban", label: "IBAN", group: "pay", secret: true, options: [] }, { key: "zzz", label: "?" }]
};

test("requests: parsed with care, unknown keys and bad values left out", () => {
  const p = D.parseDtRequests(REQ);
  assert.equal(p.reqs.length, 2);
  const q = p.reqs[0];
  assert.equal(q.id, "17");
  assert.equal(q.pay, true);
  assert.deepEqual(q.changed, ["iban", "phone_mobile", "street"]);
  assert.equal(q.fields.bogus, undefined);
  assert.equal(q.fields.pay_method, undefined);          // not one of iban / iris / other
  assert.equal(q.fields.city, "");                       // "" = cleared, kept
  assert.equal(p.meta.iban.secret, true);
  assert.equal(p.meta.zzz, undefined);
  assert.equal(D.parseDtRequests({}), null);
  assert.equal(D.parseDtRequests(null), null);
});

function crmData() {
  const d = C.empty();
  d.cust = [{ id: "cust000001", m: 10, name: "Άννα Παπά", kind: "person", st: "active", email: "anna@example.gr", people: [{ c: "ct1", n: "Άννα Παπά" }] },
            { id: "cust000002", m: 10, name: "Νίκος", kind: "person", st: "active" }];
  d.rsl = [{ id: "cust000001", m: 10, n: ["Άννα Παπά"] }];
  return C.norm(d);
}

test("import: each request for a linked partner becomes one follow-up; ids are the same everywhere", () => {
  const data = crmData(), p = D.parseDtRequests(REQ);
  const x = D.dtImportPlan(C, data, "shop1", "shop1", p.reqs);
  assert.equal(x.plan.length, 1);
  assert.equal(x.plan[0].cust.id, "cust000001");
  assert.equal(x.left.length, 1);
  assert.equal(x.left[0].ben, "Κανείς");
  const ids = D.dtIds("shop1", "17");
  assert.deepEqual(D.dtIdsOf(ids.fup), ids);
  assert.equal(D.dtKind(ids.fup), "fup");
  assert.equal(D.dtKind(ids.done), "done");
  assert.equal(D.dtKind("pff123"), "");
  assert.match(ids.fup, /^[a-z0-9]{6,40}$/);           // a CRM id
  assert.notEqual(D.dtIds("shop2", "17").fup, ids.fup);
  // already in CRM
  data.fups.push({ id: ids.fup, m: 11, cust: "cust000001", d: "2026-12-27", text: "x" });
  assert.equal(D.dtImportPlan(C, C.norm(data), "shop1", "shop1", p.reqs).plan[0].have, true);
});

test("answers: an applied or declined note closes the request; a ticked follow-up does not", () => {
  const ids = D.dtIds("shop1", "17"), q = { id: "17", state: "oros" };
  let data = crmData();
  data.fups.push({ id: ids.fup, m: 11, cust: "cust000001", d: "2026-12-27", text: "x", done: "2026-12-27" });
  data = C.norm(data);
  assert.deepEqual(D.dtCloseList(C, data, "shop1", [q]), []);
  data.acts.push({ id: ids.done, m: 12, cust: "cust000001", k: "note", at: 1, text: "Applied.\nThank you, all set.\n\nCRM updated" });
  data = C.norm(data);
  assert.deepEqual(D.dtCloseList(C, data, "shop1", [q]), [{ id: "17", state: "applied", reply: "Thank you, all set." }]);
  assert.deepEqual(D.dtCloseList(C, data, "shop1", [{ id: "17", state: "new" }]), []);
  // a deleted follow-up without a note = declined
  let d2 = crmData();
  d2.tombs[ids.fup] = 20;
  d2 = C.norm(d2);
  assert.deepEqual(D.dtOutcome(C, d2, ids), { state: "declined", reply: "" });
});

test("the note on the card never shows a hidden value", () => {
  const q = D.parseDtRequests(REQ).reqs[0];
  const tx = D.actText(q, { head: "Sent:", cleared: "(cleared)", pay: "Payment changed.", note: "Note:" }, (k) => k);
  assert.ok(tx.indexOf("695") > 0);                      // the last 4 only
  assert.ok(tx.indexOf("0110") < 0);
  assert.ok(tx.indexOf("6971") < 0);
  assert.ok(tx.indexOf("123456789") < 0);
  assert.ok(tx.indexOf("1980") < 0 && tx.indexOf("3-15") < 0);
  assert.ok(tx.indexOf("Αιόλου 10") > 0);                // not hidden
  assert.ok(tx.indexOf("city: (cleared)") > 0);
  assert.ok(tx.indexOf("Νέα τράπεζα") > 0);
  assert.equal(D.mask("12"), "••••");
  assert.ok(tx.length <= 2000);
});

test("CRM keeps tax on the customer, payment and registries in its own cd list", () => {
  const data = crmData(), cust = data.cust[0];
  const r = D.crmPatch(C, data, cust, { afm: "123 456 789", doy: "Α' Αθηνών", iban: "gr16 0110", pay_method: "iban", reg_osdel: "OS-1", father_name: "Γιώργος", street: "x", newsletter: "yes" });
  assert.equal(r.cust.afm, "123456789");
  assert.equal(r.cust.doy, "Α' Αθηνών");
  assert.equal(r.cust.street, undefined);
  assert.deepEqual(r.cd.f, { father_name: "Γιώργος", iban: "GR160110", pay_method: "iban", reg_osdel: "OS-1" });
  // saved, merged, cleared with ""
  data.cust[0] = Object.assign({}, r.cust, { m: 20 });
  data.cd = [Object.assign({}, r.cd, { m: 20 })];
  const d1 = C.norm(data);
  assert.deepEqual(C.cdOf(d1, d1.cust[0]).iban, "GR160110");
  const r2 = D.crmPatch(C, d1, d1.cust[0], { iban: "", afm: "123456789" });
  assert.equal(r2.cust, null);                           // afm the same
  assert.equal(r2.cd.f.iban, undefined);
  // an older device without cd keeps the row in the union (own list)
  const older = JSON.parse(JSON.stringify(d1));
  delete older.cd;
  assert.deepEqual(C.merge(older, d1).cd, d1.cd);
  assert.deepEqual(C.merge(d1, older).cd, d1.cd);
  // a deleted partner takes its row along
  const gone = JSON.parse(JSON.stringify(d1));
  gone.tombs.cust000001 = 99;
  assert.equal(C.norm(gone).cd, undefined);
  // data without details keeps its bytes
  assert.equal("cd" in C.norm(crmData()), false);
  // the Newsletter list choice in cset
  assert.equal(C.normCset({ m: 1, nl: "lst_abc", pb: "Βιβλία" }).nl, "lst_abc");
  assert.equal(C.normCset({ m: 1, nl: "<x>" }).nl, undefined);
});

function contact() {
  return { id: "ct1", given: "Άννα", middle: "", family: "Παπά", nickname: "", org: "", jobTitle: "", phones: [{ v: "2101234567", type: "home" }],
           emails: [{ v: "anna@mail.gr", type: "home" }], addresses: [{ street: "Παλιά 1", city: "Αθήνα", zip: "10551", region: "", country: "Ελλάδα", type: "home" }],
           websites: [{ v: "https://www.facebook.com/old", type: "other" }, { v: "https://anna.gr", type: "home" }], im: [], events: [], relations: [],
           labelIds: [], starred: false, note: "", avatar: null, mtime: 100 };
}

test("Contacts: name, address, phones, Viber, links and the birthday go to their rows", () => {
  const ct = contact();
  const changed = D.contactPatch(ct, { first_name: "Άννα-Μαρία", street: "Αιόλου 10", city: "", area: "Κέντρο", postcode: "10551",
    phone_mobile: "6971234567", phone_land: "", viber: "6971234567", facebook: "anna.new", instagram: "@anna.p", website: "anna-books.gr",
    tiktok: "javascript:alert(1)", birth_date: "15/03/1980", occupation: "Συγγραφέας", iban: "GR16", newsletter: "yes" });
  assert.equal(ct.given, "Άννα-Μαρία");
  assert.equal(ct.family, "Παπά");
  assert.deepEqual(ct.addresses[0], { street: "Αιόλου 10", city: "", zip: "10551", region: "Κέντρο", country: "Ελλάδα", type: "home" });
  assert.deepEqual(ct.phones, [{ v: "6971234567", type: "mobile" }]);   // landline cleared, mobile added
  assert.deepEqual(ct.im, [{ v: "Viber: 6971234567", type: "other" }]);
  assert.deepEqual(ct.websites, [{ v: "https://www.facebook.com/anna.new", type: "other" }, { v: "https://anna-books.gr", type: "home" },
                                 { v: "https://www.instagram.com/anna.p", type: "other" }]);
  assert.deepEqual(ct.events, [{ day: "03-15", year: 1980, type: "birthday", label: "" }]);
  assert.equal(ct.jobTitle, "Συγγραφέας");
  assert.ok(changed.indexOf("iban") < 0 && changed.indexOf("tiktok") < 0);
  assert.ok(changed.indexOf("birth_date") >= 0 && changed.indexOf("city") >= 0);
  // the same again changes nothing
  assert.deepEqual(D.contactPatch(ct, { phone_mobile: "697 123 4567", street: "Αιόλου 10", birth_date: "1980-03-15", facebook: "https://facebook.com/anna.new/" }), []);
  // a cleared birthday, and a name never left empty
  assert.deepEqual(D.contactPatch(ct, { birth_date: "", first_name: "", last_name: "" }), ["birth_date"]);
  assert.equal(ct.given, "Άννα-Μαρία");
  assert.equal(D.contactPatch(ct, { birth_date: "31/02/1980" }).length, 0);
  // Contacts' own stamps: only the changed fields move
  const prev = contact();
  MG.restamp(null, prev, 100);
  const before = JSON.parse(JSON.stringify(prev)), cur = JSON.parse(JSON.stringify(prev));
  D.contactPatch(cur, { phone_mobile: "6970000000" });
  MG.restamp(before, cur, 500);
  assert.equal(cur.fm.phones, 500);
  assert.equal(cur.fm.given, 100);
  // a new contact
  const n = D.newContact("ctNEW", "Νίκος", "Ζ", 7);
  D.contactPatch(n, { city: "Πάτρα" });
  assert.equal(n.addresses[0].city, "Πάτρα");
  assert.equal(MG.restamp(null, n, 7).fm.given, 7);
});

function nlData(lists) {
  const d = NC.normalize({});
  d.lists = lists.map((id) => ({ id, m: 1, name: "List " + id, chan: "", from: "", fromName: "", reply: "", lang: "el", addr: "", why: "", theme: "classic", color: "#d4af37", salt: "s" + id }));
  return NC.normalize(d);
}

test("Newsletter: yes subscribes on the chosen list, no unsubscribes everywhere, empty does nothing", () => {
  let d = nlData(["lst1"]);
  let r = D.nlPlan(NC, d, { want: "yes", email: "Anna@Mail.gr", name: "Άννα", list: "", now: 1000 });
  assert.equal(r.res, "sub");
  d = r.data;
  const s = NC.live(d.subs)[0];
  assert.equal(NC.status(s), "on");
  assert.equal(s.src, "crm");
  assert.equal(D.nlPlan(NC, d, { want: "yes", email: "anna@mail.gr", list: "lst1", now: 2000 }).res, "same");
  r = D.nlPlan(NC, d, { want: "no", email: "anna@mail.gr", now: 3000 });
  assert.equal(r.res, "unsub");
  assert.equal(NC.status(NC.live(r.data.subs)[0]), "off");
  // their own yes again brings them back
  const back = D.nlPlan(NC, r.data, { want: "yes", email: "anna@mail.gr", list: "lst1", now: 4000 });
  assert.equal(back.res, "again");
  assert.equal(NC.status(NC.live(back.data.subs)[0]), "on");
  assert.equal(D.nlPlan(NC, d, { want: "", email: "anna@mail.gr", now: 1 }).res, "none");
  assert.equal(D.nlPlan(NC, d, { want: "yes", email: "", now: 1 }).res, "noemail");
  // two lists and none chosen: asked
  assert.equal(D.nlPlan(NC, nlData(["lsta1", "lstb2"]), { want: "yes", email: "x@y.gr", now: 1 }).res, "nolist");
  assert.equal(D.nlPlan(NC, nlData(["lsta1", "lstb2"]), { want: "yes", email: "x@y.gr", list: "lstb2", now: 1 }).list, "lstb2");
  // a complaint is never undone
  const sp = JSON.parse(JSON.stringify(d));
  sp.subs[0].off = 5000; sp.subs[0].offSt = "spam"; sp.subs[0].m = 5000;
  assert.equal(D.nlPlan(NC, NC.normalize(sp), { want: "yes", email: "anna@mail.gr", list: "lst1", now: 6000 }).res, "left");
});

test("prefill: what orOS knows, in the portal's fields, without empty values", () => {
  const data = crmData();
  data.cust[0].afm = "123456789";
  data.cd = [{ id: "cust000001", m: 11, f: { iban: "GR16", reg_nlg: "123" } }];
  const d1 = C.norm(data);
  const it = D.prefillItem(C, d1, d1.cust[0], Object.assign(contact(), { im: [{ v: "Viber: 697", type: "other" }],
    events: [{ day: "03-15", year: 1980, type: "birthday", label: "" }] }), "Άννα Παπά");
  assert.equal(it.ben, "Άννα Παπά");
  assert.deepEqual(it.fields, { first_name: "Άννα", last_name: "Παπά", street: "Παλιά 1", city: "Αθήνα", postcode: "10551", phone_land: "2101234567",
    viber: "697", facebook: "https://www.facebook.com/old", website: "https://anna.gr", birth_date: "15/03/1980", afm: "123456789", iban: "GR16", reg_nlg: "123" });
  assert.equal(L.checkReq("woo", D.reqPrefill([it], false, true)), "");
  assert.equal(D.prefillItem(C, d1, d1.cust[1], null, "Νίκος"), null);
  const pr = D.parsePrefill({ dry_run: true, items: [
    { ben: "Άννα", set: ["iban", "zz"], skipped: ["city"], errors: {}, ok: true },
    { ben: "Νίκος", set: ["afm"], skipped: [], errors: { afm: "bad", zz: "unknown" }, ok: false },
    { ben: "Ξένος", ok: false, error: "unknown_ben" },
    { ben: "Μαρία", set: [], skipped: [], errors: { _: "key" }, ok: false }] });
  assert.equal(pr.dry, true);
  assert.deepEqual(pr.n, { items: 4, ok: 1, set: 1, skipped: 1, bad: 1, unknown: 1, key: 1 });
  assert.deepEqual(pr.items[1], { ben: "Νίκος", ok: false, set: [], skipped: [], bad: ["afm"], unknown: false, key: false });
  assert.deepEqual(D.parseDetails({ v: 1, fields: [], details: [{ ben: "Άννα", updated: "2026-12-27", by: "creator", filled: ["iban", "zz", 5] },
    { ben: "Μαρία", unreadable: true }, { ben: "" }] }),
    { "Άννα": { at: "2026-12-27", by: "creator", key: false, keys: ["iban"] }, "Μαρία": { at: "", by: "", key: true, keys: [] } });
  assert.equal(D.parseDetails([{ ben: "Άννα", fields: { iban: "GR16" } }]), null);   // the values form is not read
  assert.equal(D.parseDetails({ x: 1 }), null);
  assert.equal(L.checkReq("woo", D.REQ_DT_ALL), "");
  assert.equal(D.parsePrefill({ ok: "yes" }), null);
});
