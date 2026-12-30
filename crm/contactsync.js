// ============================================================
// orOS CRM ↔ Contacts — two-way sync of linked records (CT-CRM)
// (crm/contactsync.js, window.OrosCrmContactSync, v1.0.0)
// ============================================================
// Pure logic, no DOM, no storage, no clock: callers pass "now", the
// CRM core (C = OrosCrmCore) and the Contacts merge (MG =
// OrosContactsMerge, for the contacts' field stamps). The shell runs
// run() on the stored copies of both apps and writes back what
// changed (each app's own rules: CRM's norm and stamps, Contacts'
// restamp); the CRM app calls stampEdits() on every write and shows
// diffs() with keep().
//
// Pairs. A customer of kind "person" whose first linked person (a
// people row with a contact id) is still in Contacts IS that contact:
//   name     ↔ given + middle + family
//   phone    ↔ first phone        email ↔ first e-mail
//   web      ↔ first website      job   ↔ job title
//   addr     ↔ first address (street, zip city, region)
//   country  ↔ the first address's country
// Nothing else is touched (tax number, notes, tags, birthdays, the
// other phones / e-mails stay as they are). A company's linked people
// are its staff: when the company is renamed in CRM, a linked contact
// whose company field still holds an earlier name follows it.
//
// The rule, per field (CRM keeps its side in the cs row, crm/core.js
// 1.8: [value, stamp], merged field by field):
//   - same value on both sides → nothing.
//   - both stamps known → the newer change wins (a tie: Contacts).
//   - CRM's stamp unknown (a pair that existed before this sync):
//     a contact changed since the pair started wins; an empty side is
//     filled from the other; two different values are a difference
//     (stamp -1) that only the user settles (keep()).
// Copies write a value only when it really changes the other side,
// and a value one side can't hold exactly is never written (no loop,
// no endless uploads): after one pass both sides are equal.
// ============================================================
(function (root) {
  "use strict";

  var FIELDS = ["name", "phone", "email", "web", "job", "addr", "country"];
  var SRC = { name: ["given", "middle", "family"], phone: ["phones"], email: ["emails"],
              web: ["websites"], job: ["jobTitle"], addr: ["addresses"], country: ["addresses"] };
  var LIST = { phone: "phones", email: "emails", web: "websites" };
  var LIST_TYPE = { phones: "mobile", emails: "other", websites: "other" };
  var PART_MAX = 60;           // Contacts: given / middle / family
  var LIMIT = { phones: 40, emails: 120, websites: 300, jobTitle: 80, street: 120, city: 60, zip: 20, region: 60, country: 60, org: 80 };

  function J(v) { return JSON.stringify(v === undefined ? null : v); }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function str(v) { return typeof v === "string" ? v : ""; }
  function byId(list, id) {
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  // ---------- The contact's side, in CRM's form ----------
  function addrLine(a) {
    if (!a) return "";
    var zc = [str(a.zip).trim(), str(a.city).trim()].filter(Boolean).join(" ");
    return [str(a.street).trim(), zc, str(a.region).trim()].filter(Boolean).join(", ");
  }
  function firstV(list) { return Array.isArray(list) && list[0] && typeof list[0].v === "string" ? list[0].v : ""; }
  function contactVals(C, ct) {
    var a0 = Array.isArray(ct.addresses) ? ct.addresses[0] : null;
    var M = C.CS_FIELDS;
    return {
      name: C.cleanText([str(ct.given), str(ct.middle), str(ct.family)].map(function (s) { return s.trim(); }).filter(Boolean).join(" "), M.name),
      phone: C.cleanText(firstV(ct.phones), M.phone),
      email: C.cleanText(firstV(ct.emails), M.email),
      web: C.cleanText(firstV(ct.websites), M.web),
      job: C.cleanText(str(ct.jobTitle), M.job),
      addr: C.cleanText(addrLine(a0), M.addr),
      country: C.cleanText(a0 ? str(a0.country) : "", M.country)
    };
  }
  function contactStamp(MG, ct, k) {
    var s = 0;
    SRC[k].forEach(function (f) {
      var v = MG && typeof MG.fieldStamp === "function" ? MG.fieldStamp(ct, f) : (ct.mtime || 0);
      if (typeof v === "number" && isFinite(v) && v > s) s = v;
    });
    return s;
  }

  // ---------- Writing one field into a contact (a copy) ----------
  function splitName(v, ct) {
    var fam = str(ct.family).trim(), mid = str(ct.middle).trim(), rest, family;
    if (fam && v.length > fam.length && v.slice(-(fam.length + 1)) === " " + fam) {
      family = fam; rest = v.slice(0, -(fam.length + 1));
    } else {
      var i = v.lastIndexOf(" ");
      if (i < 0) { family = ""; rest = v; } else { family = v.slice(i + 1); rest = v.slice(0, i); }
    }
    var given = rest, middle = "";
    if (mid && rest.length > mid.length && rest.slice(-(mid.length + 1)) === " " + mid) {
      middle = mid; given = rest.slice(0, -(mid.length + 1));
    }
    return { given: given, middle: middle, family: family };
  }
  function sameV(k, a, b) {
    return k === "emails" ? a.toLowerCase() === b.toLowerCase() : a === b;
  }
  // false when the contact can't hold v exactly (it is then left alone)
  function setField(C, ct, k, v) {
    if (k === "name") {
      if (!v) return false;
      var p = splitName(v, ct);
      if (p.given.length > PART_MAX || p.middle.length > PART_MAX || p.family.length > PART_MAX) return false;
      ct.given = p.given; ct.middle = p.middle; ct.family = p.family;
    } else if (LIST[k]) {
      var key = LIST[k], list = Array.isArray(ct[key]) ? ct[key] : [];
      if (!v) {
        if (!list.length) return true;
        list.splice(0, 1);                // the next one becomes the first
        ct[key] = list;
        return true;                       // (and flows back to CRM next pass)
      }
      if (v.length > LIMIT[key]) return false;
      var at = -1;
      list.forEach(function (r, i) { if (at < 0 && r && sameV(key, str(r.v), v)) at = i; });
      if (at > 0) list.unshift(list.splice(at, 1)[0]);
      else if (at < 0) {
        if (list.length) list[0] = { v: v, type: list[0].type || LIST_TYPE[key] };
        else list.push({ v: v, type: LIST_TYPE[key] });
      }
      ct[key] = list;
    } else if (k === "job") {
      if (v.length > LIMIT.jobTitle) return false;
      ct.jobTitle = v;
    } else if (k === "addr" || k === "country") {
      var addrs = Array.isArray(ct.addresses) ? ct.addresses : [];
      var a = addrs[0] ? Object.assign({}, addrs[0]) : { street: "", city: "", zip: "", region: "", country: "", type: "other" };
      if (k === "country") {
        if (v.length > LIMIT.country) return false;
        a.country = v;
      } else {
        // keep zip / city / region when the line still ends with them
        var tail = addrLine({ zip: a.zip, city: a.city, region: a.region });
        if (v && tail && v.length > tail.length + 2 && v.slice(-(tail.length + 2)) === ", " + tail) {
          a.street = v.slice(0, -(tail.length + 2));
        } else {
          a.street = v; a.city = ""; a.zip = ""; a.region = "";
        }
        if (a.street.length > LIMIT.street) return false;
      }
      if (!str(a.street) && !str(a.city) && !str(a.zip) && !str(a.region) && !str(a.country)) {
        if (addrs.length) addrs.splice(0, 1);
      } else if (addrs.length) addrs[0] = a;
      else addrs.push(a);
      ct.addresses = addrs;
    } else return false;
    var back = contactVals(C, ct)[k];
    return back === v || (!v && !!LIST[k]);
  }

  // ---------- The rule ----------
  // crmVal / rs: CRM's value and stamp (rs null = unknown);
  // pending: an earlier pass left a difference to the user.
  function decide(crmVal, rs, cv, cs, t, pending) {
    if (crmVal === cv) return "same";
    if (rs !== null) return rs > cs ? "crm" : "contact";
    if (cs > t) return "contact";
    if (pending) return "diff";
    if (crmVal === "") return "contact";
    if (cv === "") return "crm";
    return "diff";
  }
  function crmSide(row, cust, k) {
    var rec = row && row.f ? row.f[k] : null;
    var rv = cust[k] || "";
    if (!rec) return { val: rv, rs: null, pending: false, rec: null };
    return { val: rec[0], rs: rec[1] >= 0 ? rec[1] : null, pending: rec[1] === -1, rec: rec };
  }
  function pairOf(cust, ctMap) {
    if (!cust || cust.kind !== "person" || !Array.isArray(cust.people)) return null;
    for (var i = 0; i < cust.people.length; i++) {
      if (cust.people[i].c) return ctMap[cust.people[i].c] || null;
    }
    return null;
  }
  // The contacts that are alive (a tombstone or a del flag: gone)
  function contactMap(ctd) {
    var map = {}, dead = {};
    if (ctd && Array.isArray(ctd.deleted)) ctd.deleted.forEach(function (x) { if (x && typeof x.id === "string") dead[x.id] = 1; });
    if (ctd && Array.isArray(ctd.contacts)) ctd.contacts.forEach(function (c) {
      if (c && typeof c.id === "string" && c.id && !dead[c.id] && !c.del) map[c.id] = c;
    });
    return map;
  }

  // ---------- One pass over both apps ----------
  // → { crm: new CRM data | null, contacts: new Contacts data | null,
  //     cust: customers changed, ct: contacts changed }
  function run(C, MG, crmRaw, ctRaw, now) {
    var out = { crm: null, contacts: null, cust: 0, ct: 0 };
    if (!C || !crmRaw || !ctRaw || !Array.isArray(ctRaw.contacts)) return out;
    var data = C.norm(crmRaw);
    var ctd = clone(ctRaw);
    var ctMap = contactMap(ctd);
    var rows = {};
    (data.cs || []).forEach(function (r) { rows[r.id] = r; });
    var crmDirty = false, prevCt = {};
    function touch(ct) { if (!prevCt[ct.id]) prevCt[ct.id] = clone(ct); }

    data.cust.forEach(function (cust, ci) {
      var orig = rows[cust.id] || null;
      var row = orig ? clone(orig) : { id: cust.id, m: 0 };
      var ct = pairOf(cust, ctMap);
      var next = null, src = 0;
      if (ct) {
        if (row.c !== ct.id) { row.c = ct.id; row.t = now; delete row.f; }
        var vals = contactVals(C, ct);
        FIELDS.forEach(function (k) {
          var cv = vals[k], cs = contactStamp(MG, ct, k), side = crmSide(row, cust, k);
          var d = decide(side.val, side.rs, cv, cs, row.t, side.pending), target = side.val;
          row.f = row.f || {};
          if (d === "same") {
            if (!side.rec || side.pending) row.f[k] = [cv, Math.max(cs, 0)];
          } else if (d === "contact") {
            if (k === "name" && !cv) return;           // a customer always keeps a name
            target = cv;
            row.f[k] = [cv, Math.max(cs, 0)];
            if (cs > src) src = cs;
          } else if (d === "crm") {
            var tmp = clone(ct);
            if (setField(C, tmp, k, side.val)) {
              touch(ct);
              Object.keys(tmp).forEach(function (f) { ct[f] = tmp[f]; });
              if (!side.rec) row.f[k] = [side.val, now];   // a filled blank: agreed from now on
            }
          } else if (!side.rec) row.f[k] = [side.val, -1];  // a difference: the user decides
          if (!Object.keys(row.f).length) delete row.f;
          if (target !== (cust[k] || "")) {
            next = next || clone(cust);
            if (target) next[k] = target; else delete next[k];
          }
        });
      } else if (cust.kind !== "person" && (cust.people || []).some(function (p) { return p.c; })) {
        if (!row.n) row.n = cust.name;
        else if (row.n !== cust.name) {
          var old = [row.n].concat(row.o || []).filter(function (s, i, a) { return s !== cust.name && a.indexOf(s) === i; });
          row.n = cust.name;
          if (old.length) row.o = old.sort().slice(0, C.LIMITS.csOld); else delete row.o;
        }
        if (row.o) cust.people.forEach(function (p) {
          var pc = p.c ? ctMap[p.c] : null;
          if (!pc) return;
          var org = C.cleanText(pc.org, 120);
          if (org && org !== cust.name && row.o.indexOf(org) >= 0 && cust.name.length <= LIMIT.org) {
            touch(pc);
            pc.org = cust.name;
          }
        });
      } else return;
      if (next) {
        next.m = Math.max(cust.m + 1, src);
        if (data.tombs[next.id] && data.tombs[next.id] >= next.m) next.m = data.tombs[next.id] + 1;
        var nc = C.normCust(next);
        if (nc) { data.cust[ci] = nc; crmDirty = true; out.cust++; }
      }
      if (J(row) !== J(orig)) {
        row.m = Math.max(now, orig ? orig.m + 1 : 0);
        rows[row.id] = row;
        crmDirty = true;
      }
    });
    if (crmDirty) {
      data.cs = Object.keys(rows).map(function (id) { return rows[id]; });
      out.crm = C.norm(data);
    }
    var ids = Object.keys(prevCt);
    ids.forEach(function (id) {
      var cur = ctMap[id];
      if (J(prevCt[id]) === J(cur)) return;
      if (MG && typeof MG.restamp === "function") MG.restamp(prevCt[id], cur, now);
      else cur.mtime = Math.max(now, (prevCt[id].mtime || 0) + 1);
      out.ct++;
    });
    if (out.ct) out.contacts = ctd;
    return out;
  }

  // ---------- CRM's own edits (crm.js commit, Assistant edits) ----------
  // A mapped field of a synced customer that changed between `prev`
  // and `next` takes the customer's new stamp in its cs row. Mutates
  // and returns next (CRM data, normalized).
  function stampEdits(C, prev, next) {
    if (!next || !Array.isArray(next.cs) || !next.cs.length) return next;
    var before = {};
    (prev && Array.isArray(prev.cust) ? prev.cust : []).forEach(function (c) { before[c.id] = c; });
    next.cs.forEach(function (row, i) {
      if (!row.c) return;
      var c = byId(next.cust, row.id), p = before[row.id];
      if (!c || !p) return;
      var nr = null;
      FIELDS.forEach(function (k) {
        var v = c[k] || "";
        if ((p[k] || "") === v) return;
        var rec = row.f && row.f[k];
        if (rec && rec[0] === v && rec[1] >= 0) return;   // the sync wrote it
        nr = nr || clone(row);
        nr.f = nr.f || {};
        nr.f[k] = [v, c.m];
      });
      if (nr) { nr.m = Math.max(row.m + 1, c.m); next.cs[i] = nr; }
    });
    return next;
  }

  // ---------- Differences left to the user (CRM card) ----------
  function diffs(C, MG, data, ctRaw, custId) {
    var cust = byId(data && data.cust, custId);
    var ct = cust ? pairOf(cust, contactMap(ctRaw)) : null;
    if (!ct) return [];
    var row = byId(data.cs, custId);
    if (row && row.c !== ct.id) row = null;
    var t = row ? row.t : Infinity, vals = contactVals(C, ct), out = [];
    FIELDS.forEach(function (k) {
      var side = crmSide(row, cust, k), cs = contactStamp(MG, ct, k);
      if (decide(side.val, side.rs, vals[k], cs, t, side.pending) === "diff") out.push({ k: k, crm: side.val, ct: vals[k] });
    });
    return out;
  }
  // The user keeps one side ("crm" | "ct") of a difference → the CRM
  // data to save (normalized) or null. Keeping CRM's value gives it a
  // stamp newer than the contact's, so the next pass writes the contact.
  function keep(C, MG, data, ctRaw, custId, k, which, now) {
    if (FIELDS.indexOf(k) < 0) return null;
    var d = C.norm(data);
    var cust = byId(d.cust, custId);
    var ct = cust ? pairOf(cust, contactMap(ctRaw)) : null;
    if (!ct) return null;
    var row = clone(byId(d.cs, custId)) || { id: custId, m: 0 };
    if (row.c !== ct.id) { row.c = ct.id; row.t = now; delete row.f; }
    var cv = contactVals(C, ct)[k], cs = contactStamp(MG, ct, k);
    var val = which === "ct" ? cv : crmSide(row, cust, k).val;
    if (k === "name" && !val) return null;
    row.f = row.f || {};
    row.f[k] = [val, which === "ct" ? Math.max(cs, 0) : Math.max(now, cs + 1)];
    row.m = Math.max(now, row.m + 1);
    d.cs = (d.cs || []).filter(function (r) { return r.id !== custId; }).concat([row]);
    if ((cust[k] || "") !== val) {
      var nc = clone(cust);
      if (val) nc[k] = val; else delete nc[k];
      nc.m = Math.max(now, cust.m + 1);
      d.cust[d.cust.indexOf(cust)] = C.normCust(nc) || cust;
    }
    return C.norm(d);
  }

  var api = {
    FIELDS: FIELDS, contactVals: contactVals, contactStamp: contactStamp, splitName: splitName,
    setField: setField, decide: decide, run: run, stampEdits: stampEdits, diffs: diffs, keep: keep
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrosCrmContactSync = api;
})(typeof self !== "undefined" ? self : this);

// ============================================================
// orOS CRM — contactsync.js, part 2: creator details from the Author
// Portal (CD-1, Revenue Splitter 1.31.0, window.OrosCrmDetails, v1.0.0)
// ============================================================
// Pure logic, no DOM, no storage, no clock (callers pass "now"). Lives
// here because both the CRM app and the shell load this file: CRM
// pulls the requests and keeps its own part, the shell writes Contacts
// and Newsletter (shell.js orosCreatorDetails), each by its own rules.
//
// The contract (namespace rs/v1, the contracts key only, links/core.js
// RS_ROUTE; orOS pulls):
//   GET  /details-requests?state=new|oros|closed → { requests: [{ id,
//        ben, at, state, changed: [key], payment, note, fields: { key:
//        text } (only what changed; "" = cleared) }], fields: [meta] }
//   POST /details-requests/{id} { state: "oros" | "applied" |
//        "declined", reply? } ("applied" also applies on WordPress)
//   POST /details { items: [{ ben, fields }], overwrite, dry_run }
//        (prefill; only on the person's own yes, never automatic)
//   meta: { key, label, group, secret, options }
// A new request is a proposal: it becomes a follow-up and a note on the
// partner's card (secrets masked), then "oros". Nothing is changed
// before the person presses Apply; the values are read again from the
// shop then (CRM keeps no secret before that).
//
// Where each field goes (Chris 2026-12-27, Noxpress suggestion):
//   Contacts  first/last name, occupation (job title), the address
//             (street, city, area = region, postcode), landline (home),
//             mobile, Viber (an IM row "Viber: …"), the social links and
//             website (websites), birth date (the birthday, which
//             Calendar shows every year from Contacts, on this device
//             only: a feed, never shared)
//   CRM       tax number and tax office (the customer's afm / doy),
//             father's name, payment (pay_method, iban, bank,
//             iban_holder, iris, pay_note), the registries (core.js cd)
//   Newsletter "yes" subscribes the creator's e-mail (the contact's
//             first, else the partner's), "no" unsubscribes it from
//             every list, "" does nothing
// Secrets (birth date, phones, Viber, tax number, IBAN, IRIS) are never
// written into a note or shown unmasked without a tap.
//
// API (window.OrosCrmDetails; under Node require("crm/contactsync.js").details):
//   FIELDS [{ k, g, s, to }], KEYS, field(k), isSecret(k, meta)
//   REQ_DT_NEW, REQ_DT_OROS, reqDtMark(id, state, reply), reqPrefill(items, overwrite, dry)
//   parseDtRequests(json) → { reqs: [{ id, ben, at, state, changed, pay, note, fields }], meta } | null
//   parsePrefill(json) → { dry, items: [{ ben, ok, set, skipped, bad, unknown, key }], n } | null
//   REQ_DT_ALL, parseDetails(json) → { ben: { at, by, keys, key } } | null (GET rs/details?keys=1, no ben)
//   dtIds(shopId, reqId) → { fup, act, done, decl }; dtIdsOf(fupId); dtKind(rowId)
//   dtImportPlan(C, data, shopId, firstShopId, reqs) → { plan: [{ req, cust, ids, have }], left: [req] }
//   dtOutcome(C, data, ids) → { state, reply } | null; dtCloseList(C, data, shopId, reqs) → [{ id, state, reply }]
//   mask(v), shown(k, v, meta) → the value as a note may show it
//   actText(req, words, label, val?) → the note's text (≤ 2000)
//   split(fields) → { ct, crm, nl } the fields per app
//   crmPatch(C, data, cust, fields) → { cust: customer | null, cd: cd row | null }
//   contactPatch(ct, fields) → [changed keys] (mutates ct)
//   newContact(id, given, family, now) → a fresh contact
//   nlPlan(NC, raw, o) → { data | null, res, lists }
//   prefillItem(C, data, cust, ct, ben) → { ben, fields } | null
// ============================================================
(function (root) {
  "use strict";

  // k, group, secret (contract), app
  var FIELDS = [
    ["first_name", "who", 0, "ct"], ["last_name", "who", 0, "ct"], ["father_name", "who", 0, "crm"],
    ["birth_date", "who", 1, "ct"], ["occupation", "who", 0, "ct"],
    ["street", "addr", 0, "ct"], ["city", "addr", 0, "ct"], ["area", "addr", 0, "ct"], ["postcode", "addr", 0, "ct"],
    ["phone_land", "phone", 1, "ct"], ["phone_mobile", "phone", 1, "ct"], ["viber", "phone", 1, "ct"],
    ["afm", "tax", 1, "crm"], ["doy", "tax", 0, "crm"],
    ["pay_method", "pay", 0, "crm"], ["iban", "pay", 1, "crm"], ["bank", "pay", 0, "crm"], ["iban_holder", "pay", 0, "crm"],
    ["iris", "pay", 1, "crm"], ["pay_note", "pay", 0, "crm"],
    ["reg_nlg", "reg", 0, "crm"], ["reg_biblionet", "reg", 0, "crm"], ["reg_osdel", "reg", 0, "crm"], ["reg_goodreads", "reg", 0, "crm"],
    ["facebook", "social", 0, "ct"], ["instagram", "social", 0, "ct"], ["tiktok", "social", 0, "ct"], ["youtube", "social", 0, "ct"],
    ["spotify", "social", 0, "ct"], ["other_social", "social", 0, "ct"], ["website", "social", 0, "ct"],
    ["newsletter", "nl", 0, "nl"]
  ].map(function (r) { return { k: r[0], g: r[1], s: r[2] === 1, to: r[3] }; });
  var BY = {}, KEYS = FIELDS.map(function (f) { BY[f.k] = f; return f.k; });
  var MAX_RQ = 500, RQ_ID = /^[A-Za-z0-9_-]{1,64}$/, VAL_MAX = 300, LONG = { pay_note: 500, other_social: 300, website: 300 };
  var SOCIAL = { facebook: /(^|\.)(facebook\.com|fb\.com|fb\.me)$/, instagram: /(^|\.)instagram\.com$/, tiktok: /(^|\.)tiktok\.com$/,
                 youtube: /(^|\.)(youtube\.com|youtu\.be)$/, spotify: /(^|\.)spotify\.com$/ };
  var SOCIAL_BASE = { facebook: "https://www.facebook.com/", instagram: "https://www.instagram.com/", tiktok: "https://www.tiktok.com/@",
                      youtube: "https://www.youtube.com/@", spotify: "" };

  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function J(v) { return JSON.stringify(v === undefined ? null : v); }
  function line(v, max) {
    return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim() : "";
  }
  function longText(v, max) {
    return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
  }
  function field(k) { return BY[k] || null; }
  function isSecret(k, meta) { return !!(BY[k] && BY[k].s) || !!(meta && meta[k] && meta[k].secret); }
  function h32(str, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function digits(s) { return String(s || "").replace(/\D+/g, ""); }

  // ---------- Requests ----------
  var REQ_DT_NEW = { m: "GET", path: "/rs/details-requests?state=new" };
  var REQ_DT_OROS = { m: "GET", path: "/rs/details-requests?state=oros" };
  // what orOS sends as a reply: one line ≤ 500, no controls, no <>
  function reply(v) { return line(typeof v === "string" ? v.replace(/[<>]/g, "") : "", 500); }
  function reqDtMark(id, state, rp) {
    var body = { state: state }, r = state !== "oros" ? reply(rp) : "";
    if (r) body.reply = r;
    return { m: "POST", path: "/rs/details-requests/" + id, body: body };
  }
  function reqPrefill(items, overwrite, dry) {
    return { m: "POST", path: "/rs/details", body: { items: items, overwrite: overwrite === true, dry_run: dry !== false } };
  }
  function cleanVal(k, v) {
    if (typeof v !== "string") return null;
    var t = line(v, LONG[k] || VAL_MAX);
    if (k === "pay_method" && t && ["iban", "iris", "other"].indexOf(t) < 0) return null;
    if (k === "newsletter" && t && t !== "yes" && t !== "no") return null;
    return t;
  }
  function parseMeta(list) {
    var meta = {};
    (Array.isArray(list) ? list : []).slice(0, 100).forEach(function (m) {
      if (!isObj(m) || typeof m.key !== "string" || !BY[m.key]) return;
      meta[m.key] = { label: line(m.label, 80), group: line(m.group, 40), secret: m.secret === true,
                      options: Array.isArray(m.options) ? m.options.filter(function (o) { return typeof o === "string"; }).slice(0, 20).map(function (o) { return line(o, 40); }) : [] };
    });
    return meta;
  }
  function parseDtRequests(j) {
    if (!isObj(j) || !Array.isArray(j.requests)) return null;
    var reqs = [];
    j.requests.slice(0, MAX_RQ).forEach(function (r) {
      if (!isObj(r)) return;
      var id = typeof r.id === "number" && isFinite(r.id) && r.id > 0 && Math.floor(r.id) === r.id ? String(r.id) : (typeof r.id === "string" ? r.id : "");
      if (!RQ_ID.test(id)) return;
      var f = {}, n = 0;
      if (isObj(r.fields)) KEYS.forEach(function (k) {
        if (!has(r.fields, k)) return;
        var v = cleanVal(k, r.fields[k]);
        if (v !== null) { f[k] = v; n++; }
      });
      var at = Date.parse(typeof r.at === "string" ? r.at : "");
      reqs.push({ id: id, ben: line(r.ben, 120), at: isFinite(at) && at > 0 ? at : 0,
                  state: ["new", "oros", "applied", "declined", "closed"].indexOf(r.state) >= 0 ? r.state : "new",
                  changed: (Array.isArray(r.changed) ? r.changed : []).filter(function (k) { return typeof k === "string" && BY[k]; }).slice(0, KEYS.length),
                  pay: r.payment === true || (typeof r.payment === "string" && r.payment !== "" && r.payment !== "0"),
                  note: longText(r.note, 1000), fields: f, n: n });
    });
    return { reqs: reqs, meta: parseMeta(j.fields) };
  }
  // The prefill's answer (RS 1.31): { dry_run, items: [{ ben, set[],
  // skipped[], errors { key: "unknown"|"bad", "_": "key" }, ok }] }, an
  // unknown name { ben, ok: false, error: "unknown_ben" }; an item with
  // any error sets nothing → { dry, items: [{ ben, ok, set, skipped,
  // bad, unknown, key }], n: { items, ok, set, skipped, bad, unknown, key } } | null
  function parsePrefill(j) {
    if (!isObj(j) || !Array.isArray(j.items)) return null;
    var n = { items: 0, ok: 0, set: 0, skipped: 0, bad: 0, unknown: 0, key: 0 }, items = [];
    function keys(a) { return (Array.isArray(a) ? a : []).filter(function (k) { return typeof k === "string" && BY[k]; }); }
    j.items.slice(0, 2000).forEach(function (x) {
      if (!isObj(x)) return;
      var er = isObj(x.errors) ? x.errors : {}, bad = Object.keys(er).filter(function (k) { return BY[k]; }).slice(0, 40);
      var it = { ben: line(x.ben, 200), ok: x.ok === true, set: keys(x.set), skipped: keys(x.skipped), bad: bad,
                 unknown: x.error === "unknown_ben", key: has(er, "_") || x.unreadable === true };
      if (!it.ok) it.set = [];
      items.push(it);
      n.items++;
      if (it.ok) n.ok++;
      n.set += it.set.length; n.skipped += it.skipped.length;
      if (bad.length) n.bad++;
      if (it.unknown) n.unknown++;
      if (it.key) n.key++;
    });
    return { dry: j.dry_run === true, items: items, n: n };
  }
  // GET rs/details?keys=1 (no ben: names never go into a URL; keys=1:
  // only which keys are filled, never a value): { v: 1, fields, details:
  // [{ ben, updated, by, filled: [keys] | unreadable: true }] } → { ben:
  // { at, by, keys, key } } | null
  var REQ_DT_ALL = { m: "GET", path: "/rs/details?keys=1" };
  function parseDetails(j) {
    var list = isObj(j) && Array.isArray(j.details) ? j.details : null;
    if (!list) return null;
    var out = {};
    list.slice(0, 5000).forEach(function (x) {
      if (!isObj(x)) return;
      var b = line(x.ben, 200);
      if (!b) return;
      out[b] = { at: line(x.updated, 40), by: line(x.by, 40), key: x.unreadable === true,
                 keys: (Array.isArray(x.filled) ? x.filled : []).filter(function (k) { return typeof k === "string" && BY[k]; }) };
    });
    return out;
  }

  // ---------- Ids (the same on every device) ----------
  function tail(shopId, reqId) {
    var s = String(shopId) + "|rsdt|" + String(reqId);
    return h32(s, 2166136261).toString(36) + h32(s, 3735928559).toString(36);
  }
  function idsOf(t) { return { fup: "dtf" + t, act: "dta" + t, done: "dtd" + t, decl: "dtx" + t }; }
  function dtIds(shopId, reqId) { return idsOf(tail(shopId, reqId)); }
  function dtIdsOf(fupId) {
    var m = /^dtf([a-z0-9]{2,})$/.exec(typeof fupId === "string" ? fupId : "");
    return m ? idsOf(m[1]) : null;
  }
  function dtKind(id) {
    var m = /^dt([fadx])[a-z0-9]{2,}$/.exec(typeof id === "string" ? id : "");
    return m ? { f: "fup", a: "act", d: "done", x: "decl" }[m[1]] : "";
  }
  // the partner a request is for: linked to that exact beneficiary name
  // for this shop (a link without a shop, or to a shop no longer there, counts for the first)
  function custFor(C, data, shopId, firstShopId, ben) {
    var cust = null;
    if (!ben) return null;
    (data.rsl || []).some(function (r) {
      if (!r.n || r.n.indexOf(ben) < 0 || (r.a || firstShopId || "") !== shopId) return false;
      cust = C.byId(data.cust, r.id);
      return !!cust;
    });
    return cust && !(data.tombs || {})[cust.id] ? cust : null;
  }
  function dtImportPlan(C, data, shopId, firstShopId, reqs) {
    var plan = [], left = [], tombs = (data && data.tombs) || {};
    (reqs || []).forEach(function (q) {
      var cust = custFor(C, data, shopId, firstShopId, q.ben);
      if (!cust) { left.push(q); return; }
      var ids = dtIds(shopId, q.id);
      var have = !!(C.byId(data.fups || [], ids.fup) || tombs[ids.fup] || C.byId(data.acts || [], ids.act) || tombs[ids.act]);
      plan.push({ req: q, cust: cust, ids: ids, have: have });
    });
    return { plan: plan, left: left };
  }
  // The answer kept in CRM: an "applied" or "declined" note (the newer
  // when there are both; the reply is the text after its first line);
  // a deleted follow-up without a note = declined. A follow-up only
  // ticked done is not an answer: applying needs the dialog.
  function replyOf(act) {
    var tx = act && typeof act.text === "string" ? act.text : "", i = tx.indexOf("\n");
    return i < 0 ? "" : reply(tx.slice(i + 1).split("\n")[0]);
  }
  function dtOutcome(C, data, ids) {
    var tombs = (data && data.tombs) || {};
    var d = C.byId(data.acts || [], ids.done), x = C.byId(data.acts || [], ids.decl);
    if (d && tombs[d.id] >= d.m) d = null;
    if (x && tombs[x.id] >= x.m) x = null;
    if (d || x) {
      var a = !x || (d && d.m >= x.m) ? d : x;
      return { state: a === d ? "applied" : "declined", reply: replyOf(a) };
    }
    if (!C.byId(data.fups || [], ids.fup) && tombs[ids.fup]) return { state: "declined", reply: "" };
    return null;
  }
  function dtCloseList(C, data, shopId, reqs) {
    var out = [];
    (reqs || []).forEach(function (q) {
      if (q.state !== "oros") return;
      var o = dtOutcome(C, data, dtIds(shopId, q.id));
      if (o) out.push({ id: q.id, state: o.state, reply: o.reply });
    });
    return out;
  }

  // ---------- What a note may show ----------
  // the last 4 of a number; a date of birth wholly
  function mask(v, k) {
    var s = String(v || "").replace(/\s+/g, "");
    return k !== "birth_date" && s.length > 6 ? "•••• " + s.slice(-4) : "••••";
  }
  function shown(k, v, meta) { return v === "" ? "" : (isSecret(k, meta) ? mask(v, k) : v); }
  // words: { head, cleared, note, pay }; label(k) → the field's name;
  // val(k, v) (optional) → a value in the device's words (yes / no, the payment method)
  function actText(q, words, label, val) {
    var w = words || {}, lines = [String(w.head || "")];
    var keys = Object.keys(q.fields || {});
    keys.forEach(function (k) {
      var v = q.fields[k];
      var sv = v === "" ? String(w.cleared || "") : shown(k, v, null);
      if (v !== "" && !isSecret(k, null) && typeof val === "function") sv = val(k, v);
      lines.push("• " + label(k) + ": " + sv);
    });
    if (q.pay && w.pay) lines.push(String(w.pay));
    if (q.note) lines.push("", String(w.note || "") + " " + q.note);
    return lines.join("\n").slice(0, 2000);
  }

  // ---------- The fields per app ----------
  function split(fields) {
    var o = { ct: {}, crm: {}, nl: "" };
    Object.keys(fields || {}).forEach(function (k) {
      var f = BY[k];
      if (!f) return;
      if (f.to === "nl") o.nl = fields[k];
      else o[f.to][k] = fields[k];
    });
    return o;
  }
  // CRM's part: tax number / office on the customer, the rest in its cd
  // row. → { cust, cd } the rows to save (null = unchanged)
  function crmPatch(C, data, cust, fields) {
    var f = split(fields).crm, out = { cust: null, cd: null };
    if (!cust) return out;
    var nc = JSON.parse(JSON.stringify(cust)), cc = false;
    ["afm", "doy"].forEach(function (k) {
      if (!has(f, k)) return;
      var v = k === "afm" ? String(f[k]).replace(/\s+/g, "").slice(0, 20) : f[k].slice(0, 60);
      if ((nc[k] || "") === v) return;
      if (v) nc[k] = v; else delete nc[k];
      cc = true;
    });
    if (cc) out.cust = nc;
    var cur = C.cdOf(data, cust), next = JSON.parse(JSON.stringify(cur)), dc = false;
    C.CD_KEYS.forEach(function (k) {
      if (!has(f, k)) return;
      var v = f[k];
      if (k === "iban") v = v.replace(/\s+/g, "").toUpperCase();
      if ((next[k] || "") === v) return;
      if (v) next[k] = v; else delete next[k];
      dc = true;
    });
    if (dc) out.cd = C.cdRow(data, cust.id, next);
    return out;
  }

  // ---------- Contacts' part ----------
  function arr(ct, k) { if (!Array.isArray(ct[k])) ct[k] = []; return ct[k]; }
  function hostOf(u) {
    var m = /^https?:\/\/([^\/?#:]+)/i.exec(u || "");
    return m ? m[1].toLowerCase() : "";
  }
  function kindOf(u) {
    var h = hostOf(u);
    if (!h) return "";
    for (var k in SOCIAL) if (has(SOCIAL, k) && SOCIAL[k].test(h)) return k;
    return "";
  }
  // a link as Contacts keeps it: https://… (a handle becomes the
  // service's address); null = not a link orOS would open
  function linkOf(k, v) {
    var s = String(v || "").trim();
    if (!s) return "";
    if (/^https?:\/\/[^\s<>"]{1,290}$/i.test(s)) return s;
    if (/^www\.[^\s<>"]{1,280}$/i.test(s)) return "https://" + s;
    var h = /^@?([A-Za-z0-9._-]{1,60})$/.exec(s);
    if (h && SOCIAL_BASE[k]) return SOCIAL_BASE[k] + h[1];
    if ((k === "website" || k === "other_social" || SOCIAL[k]) && /^[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s<>"]{0,250})?$/.test(s)) return "https://" + s;
    return null;
  }
  function sameUrl(a, b) { return String(a).replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase() === String(b).replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase(); }
  // the website row a key owns: a social service by its address, the
  // website a home / work / blog row of no service, "other" an other row of no service
  function webIndex(list, k) {
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!isObj(r) || typeof r.v !== "string") continue;
      var kd = kindOf(r.v);
      if (SOCIAL[k] ? kd === k : (!kd && (k === "website" ? r.type !== "other" : r.type === "other"))) return i;
    }
    return -1;
  }
  function setRow(list, i, v, type, same) {
    if (!v) { if (i >= 0) { list.splice(i, 1); return true; } return false; }
    if (list.some(function (r, j) { return j !== i && isObj(r) && same(r.v, v); })) {
      if (i >= 0) { list.splice(i, 1); return true; }     // already there under another row
      return false;
    }
    if (i >= 0) {
      if (list[i].v === v || same(list[i].v, v)) return false;
      list[i] = { v: v, type: list[i].type || type };
      return true;
    }
    list.push({ v: v, type: type });
    return true;
  }
  function birthOf(v) {
    var s = String(v || "").trim(), m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) return { y: +m[1], mo: +m[2], d: +m[3] };
    if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s))) return { y: +m[3], mo: +m[2], d: +m[1] };
    if ((m = /^(\d{1,2})[\/.-](\d{1,2})$/.exec(s))) return { y: 0, mo: +m[2], d: +m[1] };
    return null;
  }
  function dayOk(b) {
    if (!b || b.mo < 1 || b.mo > 12 || b.d < 1) return false;
    if (b.y && (b.y < 1850 || b.y > 2200)) return false;
    return b.d <= new Date(Date.UTC(b.y || 2000, b.mo, 0)).getUTCDate();
  }
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  // mutates ct (a sanitized contact) → [changed keys]
  function contactPatch(ct, fields) {
    var f = split(fields).ct, changed = [];
    function did(k) { if (changed.indexOf(k) < 0) changed.push(k); }
    if (has(f, "first_name") || has(f, "last_name")) {
      var g = has(f, "first_name") ? f.first_name.slice(0, 60) : (ct.given || "");
      var fa = has(f, "last_name") ? f.last_name.slice(0, 60) : (ct.family || "");
      if ((g || fa || ct.org) && (g !== (ct.given || "") || fa !== (ct.family || ""))) {
        if (g !== (ct.given || "")) did("first_name");
        if (fa !== (ct.family || "")) did("last_name");
        ct.given = g; ct.family = fa;
      }
    }
    if (has(f, "occupation") && f.occupation.slice(0, 80) !== (ct.jobTitle || "")) { ct.jobTitle = f.occupation.slice(0, 80); did("occupation"); }
    var AK = { street: ["street", 120], city: ["city", 60], area: ["region", 60], postcode: ["zip", 20] };
    if (Object.keys(AK).some(function (k) { return has(f, k); })) {
      var adds = arr(ct, "addresses"), ai = -1;
      adds.forEach(function (a, i) { if (ai < 0 && isObj(a) && a.type === "home") ai = i; });
      if (ai < 0 && adds.length) ai = 0;
      var row = ai >= 0 ? JSON.parse(JSON.stringify(adds[ai])) : { street: "", city: "", zip: "", region: "", country: "", type: "home" };
      Object.keys(AK).forEach(function (k) {
        if (!has(f, k)) return;
        var v = f[k].slice(0, AK[k][1]);
        if ((row[AK[k][0]] || "") !== v) { row[AK[k][0]] = v; did(k); }
      });
      var empty = !row.street && !row.city && !row.zip && !row.region && !row.country;
      if (ai >= 0 && empty) adds.splice(ai, 1);
      else if (ai >= 0) adds[ai] = row;
      else if (!empty) adds.push(row);
    }
    var phones = arr(ct, "phones");
    function samePhone(a, b) { var x = digits(a), y = digits(b); return x.length >= 6 && (x === y || x.slice(-10) === y.slice(-10)); }
    [["phone_mobile", "mobile"], ["phone_land", "home"]].forEach(function (p) {
      if (!has(f, p[0])) return;
      var i = -1;
      phones.forEach(function (r, j) { if (i < 0 && isObj(r) && r.type === p[1]) i = j; });
      if (setRow(phones, i, f[p[0]].slice(0, 40), p[1], samePhone)) did(p[0]);
    });
    if (has(f, "viber")) {
      var im = arr(ct, "im"), vi = -1;
      im.forEach(function (r, j) { if (vi < 0 && isObj(r) && /^viber\b/i.test(r.v || "")) vi = j; });
      var vv = f.viber ? ("Viber: " + f.viber).slice(0, 120) : "";
      if (setRow(im, vi, vv, "other", function (a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); })) did("viber");
    }
    var webs = arr(ct, "websites");
    ["facebook", "instagram", "tiktok", "youtube", "spotify", "other_social", "website"].forEach(function (k) {
      if (!has(f, k)) return;
      var u = linkOf(k, f[k]);
      if (u === null) return;                       // not a link: left as it is
      if (setRow(webs, webIndex(webs, k), u.slice(0, 300), k === "website" ? "home" : "other", sameUrl)) did(k);
    });
    if (has(f, "birth_date")) {
      var evs = arr(ct, "events"), bi = -1;
      evs.forEach(function (e, j) { if (bi < 0 && isObj(e) && e.type === "birthday") bi = j; });
      if (!f.birth_date) { if (bi >= 0) { evs.splice(bi, 1); did("birth_date"); } }
      else {
        var b = birthOf(f.birth_date);
        if (dayOk(b)) {
          var ev = { day: p2(b.mo) + "-" + p2(b.d), year: b.y || null, type: "birthday", label: bi >= 0 ? (evs[bi].label || "") : "" };
          if (bi < 0 || evs[bi].day !== ev.day || (evs[bi].year || null) !== ev.year) {
            if (bi >= 0) evs[bi] = ev; else evs.push(ev);
            evs.sort(function (a, c) { return a.type < c.type ? -1 : (a.type > c.type ? 1 : (a.day < c.day ? -1 : 1)); });
            did("birth_date");
          }
        }
      }
    }
    return changed;
  }
  function newContact(id, given, family, now) {
    return { id: id, given: String(given || "").slice(0, 60), middle: "", family: String(family || "").slice(0, 60), nickname: "", org: "",
             jobTitle: "", phones: [], emails: [], addresses: [], websites: [], im: [], events: [], relations: [], labelIds: [],
             starred: false, note: "", avatar: null, mtime: now };
  }

  // ---------- Newsletter's part ----------
  // o: { want: "yes" | "no", email, name, list (id or ""), now }
  // res: sub (added) | again (back on the list) | unsub | same | nolist
  // (more than one list and none chosen) | noemail | left (bounced or
  // complained earlier: not added) | supp (deleted for good) | none
  function nlPlan(NC, raw, o) {
    var out = { data: null, res: "none", lists: [] };
    if (!NC || !o || (o.want !== "yes" && o.want !== "no")) return out;
    var d = NC.normalize(isObj(raw) ? raw : {}), now = o.now;
    out.lists = NC.live(d.lists).map(function (l) { return { id: l.id, name: l.name }; });
    var email = NC.normEmail(o.email || ""), key = NC.emailKey(email);
    if (!email) { out.res = "noemail"; return out; }
    if (o.want === "no") {
      var n = 0;
      d.subs.forEach(function (s, i) {
        if (s.del || NC.emailKey(s.email) !== key) return;
        var st = NC.status(s);
        if (st !== "on" && st !== "pend") return;
        var x = JSON.parse(JSON.stringify(s));
        x.m = Math.max(now, s.m + 1); x.off = Math.max(now, s.at + 1, s.conf + 1); x.offSt = "off";
        d.subs[i] = x; n++;
      });
      out.res = n ? "unsub" : "same";
      if (n) out.data = NC.normalize(d);
      return out;
    }
    var lid = o.list && NC.list(d, o.list) ? o.list : (out.lists.length === 1 ? out.lists[0].id : "");
    if (!lid) { out.res = "nolist"; return out; }
    out.list = lid;
    var cur = null, ci = -1;
    d.subs.forEach(function (s, i) { if (!s.del && s.list === lid && NC.emailKey(s.email) === key) { cur = s; ci = i; } });
    if (cur) {
      var st2 = NC.status(cur);
      if (st2 === "on") { out.res = "same"; return out; }
      if (st2 === "bounce" || st2 === "spam") { out.res = "left"; return out; }
      var y = JSON.parse(JSON.stringify(cur));          // their own "yes" again, from the portal
      y.m = Math.max(now, cur.m + 1); y.at = Math.max(now, cur.off + 1); y.conf = y.at; y.basis = "consent";
      d.subs[ci] = y;
      out.res = "again"; out.data = NC.normalize(d);
      return out;
    }
    var p = NC.planImport(d, lid, [{ email: email, name: line(o.name, 120) }], { now: now, basis: "consent", src: "crm", cn: "Author Portal" });
    if (!p.add.length) { out.res = p.supp ? "supp" : (p.left ? "left" : "same"); return out; }
    d.subs = d.subs.concat(p.add);
    out.res = "sub"; out.data = NC.normalize(d);
    return out;
  }

  // ---------- Prefill: what orOS knows, in the portal's fields ----------
  function firstOf(list, test) {
    for (var i = 0; i < (Array.isArray(list) ? list.length : 0); i++) if (isObj(list[i]) && typeof list[i].v === "string" && test(list[i])) return list[i].v;
    return "";
  }
  function prefillItem(C, data, cust, ct, ben) {
    if (!cust || !ben) return null;
    var f = {};
    function put(k, v) { v = line(v, LONG[k] || VAL_MAX); if (v) f[k] = v; }
    if (ct) {
      put("first_name", ct.given); put("last_name", ct.family); put("occupation", ct.jobTitle);
      var adds = Array.isArray(ct.addresses) ? ct.addresses : [], a = null;
      adds.forEach(function (x) { if (!a && isObj(x) && x.type === "home") a = x; });
      a = a || (isObj(adds[0]) ? adds[0] : null);
      if (a) { put("street", a.street); put("city", a.city); put("area", a.region); put("postcode", a.zip); }
      put("phone_mobile", firstOf(ct.phones, function (r) { return r.type === "mobile"; }));
      put("phone_land", firstOf(ct.phones, function (r) { return r.type === "home"; }));
      put("viber", firstOf(ct.im, function (r) { return /^viber\b/i.test(r.v); }).replace(/^viber\s*:?\s*/i, ""));
      ["facebook", "instagram", "tiktok", "youtube", "spotify", "other_social", "website"].forEach(function (k) {
        var w = Array.isArray(ct.websites) ? ct.websites : [], i = webIndex(w, k);
        if (i >= 0) put(k, w[i].v);
      });
      var b = null;
      (Array.isArray(ct.events) ? ct.events : []).forEach(function (e) { if (!b && isObj(e) && e.type === "birthday" && e.year) b = e; });
      if (b) put("birth_date", b.day.slice(3) + "/" + b.day.slice(0, 2) + "/" + b.year);  // the portal keeps DD/MM/YYYY
    }
    put("afm", cust.afm); put("doy", cust.doy);
    var cd = C.cdOf(data, cust);
    C.CD_KEYS.forEach(function (k) { put(k, cd[k]); });
    return Object.keys(f).length ? { ben: line(ben, 200), fields: f } : null;
  }

  var API = { FIELDS: FIELDS, KEYS: KEYS, field: field, isSecret: isSecret,
              REQ_DT_NEW: REQ_DT_NEW, REQ_DT_OROS: REQ_DT_OROS, reqDtMark: reqDtMark, reqPrefill: reqPrefill, reply: reply,
              parseDtRequests: parseDtRequests, parsePrefill: parsePrefill, REQ_DT_ALL: REQ_DT_ALL, parseDetails: parseDetails,
              dtIds: dtIds, dtIdsOf: dtIdsOf, dtKind: dtKind, dtImportPlan: dtImportPlan, dtOutcome: dtOutcome, dtCloseList: dtCloseList,
              mask: mask, shown: shown, actText: actText, split: split, crmPatch: crmPatch,
              contactPatch: contactPatch, newContact: newContact, linkOf: linkOf, nlPlan: nlPlan, prefillItem: prefillItem };
  if (typeof module === "object" && module.exports) module.exports.details = API;
  if (root) root.OrosCrmDetails = API;
})(typeof self !== "undefined" ? self : this);
