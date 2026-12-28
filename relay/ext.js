// ============================================================
// orOS relay — "ext" operation (Connected services: a person's own
// shop or site, e.g. WooCommerce)
// orOS first calls the shop straight from the browser. Some shops
// can't answer it (no CORS, a firewall, a host that drops the
// Authorization header); then the app sends the same requests here.
// The host is the person's own (checked like a mail server: a public
// DNS name, https, default port), the paths come from an exact
// allowlist per platform (the same list as links/core.js checkReq;
// tests/links.test.js runs one set of cases against both), bodies
// may only carry the listed keys, redirects are not followed. The
// keys are used for this call only: never stored, logged or echoed.
//
// Request:  POST /v1 { op: "ext", p: "woo", host, base, ck, cs, reqs: [...] }   (≤ 10)
//           POST /v1 { op: "ext", p: "woo", host, base, rsk, reqs: [...] }   (Revenue Splitter
//             1.14.2 contracts, 1.18.0 profile-requests / production and
//             1.31.0 details-requests / details routes only,
//             RS_ROUTE: the contracts key, never ck/cs)
//           POST /v1 { op: "ext", p: "tol", env: "test" | "live", key, reqs: [...] }
//           POST /v1 { op: "ext", p: "mlite" | "mchimp" | "brevo" | "hubspot" | "pdrive" | "stripe" | "todoist" | "github" | "printful" | "buffer" | "raindrop" | "notion" | "ebank", key, reqs: [...] }
//           POST /v1 { op: "ext", p: "cfai", key, reqs: [...] }   (AIQ-1: Cloudflare Workers AI
//             usage, https://api.cloudflare.com/client/v4<path>, Bearer; only the token check and
//             one fixed GraphQL query CF_Q with variables { a: account id, d: day }; ≤ 256 KB back)
//           POST /v1 { op: "ext", p: "trello" | "paypal", key, token, reqs: [...] }
//           POST /v1 { op: "ext", p: "toggl" | "clockify", key, reqs: [...] }, { p: "harvest", key, token (the account id), reqs }
//   Toggl https://api.track.toggl.com/api/v9<path> (Basic key:api_token), Clockify
//   https://api.clockify.me/api/v1<path> (X-Api-Key), Harvest https://api.harvestapp.com/v2<path>
//   (Bearer + Harvest-Account-Id), all read-only: the user's time entries (Timesheet T5)
//           POST /v1 { op: "ext", p: "kimai", host, base, key, reqs: [...] }
//   Kimai https://<host><base>/api<path> (Bearer), read-only: the user's timesheets
//   MailerLite https://connect.mailerlite.com/api<path> (Bearer),
//   Mailchimp https://<dc>.api.mailchimp.com/3.0<path> (dc = the key's
//   suffix, Basic), Brevo https://api.brevo.com/v3<path> (header api-key),
//   HubSpot https://api.hubapi.com<path> (Bearer), Pipedrive
//   https://api.pipedrive.com/api/v2<path> (header x-api-token); both read-only;
//   Stripe https://api.stripe.com/v1<path> (Bearer, restricted key, read-only)
//   Enable Banking https://api.enablebanking.com<path> (Bearer JWT signed on the
//   person's device with their own application's key, read-only account information)
//   PayPal https://api-m.paypal.com<path> (Bearer token the relay gets for this call
//   from the person's own REST app: key = Client ID, token = Secret; read-only
//   transaction search)
//   Todoist https://api.todoist.com/api/v1<path> (Bearer, read-only: projects, open tasks)
//   Trello https://api.trello.com/1<path> (OAuth header: key + token), GitHub
//   https://api.github.com<path> (Bearer): read-only, a board / a repository's issues /
//   the open issues assigned to the token's owner
//   Raindrop.io https://api.raindrop.io/rest/v1<path> (Bearer, read-only: collections, bookmarks)
//   Notion https://api.notion.com/v1<path> (Bearer, Notion-Version 2022-06-28, read-only:
//   search for pages or databases, a block's children, a database's rows)
//           POST /v1 { op: "ext", p: "ininja", host, base, key, reqs: [...] }
//   Invoice Ninja https://<host><base>/api/v1<path> (X-API-TOKEN), read-only
//           POST /v1 { op: "ext", p: "odoo", host, base, db?, key, reqs: [...] }
//   Odoo https://<host><base>/json/2<path> (Bearer, X-Odoo-Database = db),
//   read-only: search_read with fixed filters and fields (POSTs that read)
//   req: { m: "GET" | "PUT" | "POST", path, body? (JSON text) }
//   WooCommerce only: { m: "GET", path: "/wp-content/uploads/…", img: 1 } = a
//   product picture from the shop's own address, without the keys
//   (Newsletter, when the shop doesn't let a browser read its pictures);
//   ≤ 512 KB, alone in its call (base64 costs relay CPU);
//   answer { status, type, b64 } or { status, err: "type" | "too-big" }
//   WooCommerce: https://<host><base>/wp-json/wc/v3<path>; the contracts routes
//   "/rs/contract…" go to https://<host><base>/wp-json/rs/v1/contract… with X-RS-Key
//   timologisi.online (Greek e-invoicing provider, fixed hosts):
//     https://provider-dev.timologisi.online/api/v1/Provider<path> (test)
//     https://provider.timologisi.online/api/v1/Provider<path>     (live)
//     header API-KEY; SendInvoices waits for AADE, so a longer timeout
// Answer:   { ok: true, data: { res: [ one per request, same order ] } }
//   { status, body (text ≤ 2 MB) } | { status, err: "too-big" }
//   | { err: "timeout" | "network" | "skipped" (never sent: the call's time ran out first) }
// ============================================================

import { validHost } from "./core.js";

export const EXT_LIMITS = {
  reqs: 10,
  reqBytes: 16 * 1024,              // one request body
  bodyOut: 2 * 1024 * 1024,         // one response body (a page of 100 products)
  totalOut: 8 * 1024 * 1024,        // all response bodies of one call
  imgOut: 512 * 1024,               // one product picture (bytes, before base64); base64 of 2 MB costs ~25 ms CPU, Free plan has ~10
  concurrency: 4,
  timeout: 20000,                   // ms, per request
  budget: 28000                     // ms, the whole call
};
// Per platform where it differs from the above.
const LIMITS_BY = {
  tol: { reqBytes: 64 * 1024, timeout: 65000, budget: 70000 },
  // a batch of subscribers (≤ 250 or 50 per request)
  mlite: { reqBytes: 64 * 1024 },
  mchimp: { reqBytes: 64 * 1024 },
  brevo: { reqBytes: 64 * 1024 },
  // AIQ-1: one day's neurons are a few hundred bytes; the CPU rule caps the rest
  cfai: { bodyOut: 256 * 1024, reqs: 2 }
};
function lim(p, k) { return LIMITS_BY[p] && LIMITS_BY[p][k] !== undefined ? LIMITS_BY[p][k] : EXT_LIMITS[k]; }
// RS-CTR: Revenue Splitter's contracts list (POST /rs/contracts) is the
// one WooCommerce body allowed to be larger, and only alone in its call.
// Workers Free gives ~10 ms CPU: parsing and re-stringifying ~770 KB takes
// ~11 ms, so the relay takes at most 256 KB (~600 rows); a larger list goes
// straight to the shop only (links/host.js, links/core.js relayTooBig).
export const RS_RELAY_BYTES = 256 * 1024;
function rsPush(p, reqs) {
  return p === "woo" && Array.isArray(reqs) && reqs.length === 1 && !!reqs[0] &&
    reqs[0].m === "POST" && (reqs[0].path === "/rs/contracts" || reqs[0].path === "/rs/production" || reqs[0].path === "/rs/details");
}
// AS-ML: one MailerLite campaign draft with its HTML (≤ 100,000
// characters), alone in its call, gets the same 256 KB for the same reason.
function mlDraft(p, reqs) {
  return p === "mlite" && Array.isArray(reqs) && reqs.length === 1 && !!reqs[0] && reqs[0].m === "POST" && reqs[0].path === "/campaigns";
}
function bodyCap(p, reqs) { return rsPush(p, reqs) || mlDraft(p, reqs) ? RS_RELAY_BYTES : lim(p, "reqBytes"); }
// The largest "ext" request JSON a call can need (relay/core.js): its
// request bodies, escaped once more inside the outer JSON.
export function extCap(b) {
  const p = b && b.p;
  return Math.max(EXT_LIMITS.reqs * EXT_LIMITS.reqBytes, bodyCap(p, b && b.reqs)) * 2;
}

// AS-GH: GitHub repository routes the Assistant reads (= relay/ext.js)
const GH_RP = "^\\/repos\\/[A-Za-z0-9-]{1,39}\\/[A-Za-z0-9._-]{1,100}\\/";
function GH_REPO(rest) { return new RegExp(GH_RP + rest + "$"); }
const GH_CONTENTS = new RegExp(GH_RP + "contents(\\/(?!\\.\\.?(\\/|$))[A-Za-z0-9._-]{1,100}){1,12}$");
const GH_REF = /^(?!.*\.\.)[A-Za-z0-9._\/-]{1,100}$/;
const NUM = /^[0-9]{1,9}$/, PER = /^([1-9]|[1-9][0-9]|100)$/,
      DT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$/,
      WORDS = /^[a-z][a-z,-]{0,80}$/, ORDERBY = /^(date|id|modified|title)$/, ORD = /^(asc|desc)$/;
function q(extra) { return Object.assign({ page: NUM, per_page: PER, orderby: ORDERBY, order: ORD }, extra || {}); }
// a quantity (Stock), or a price from a supplier's price list (Stock wave P10)
const PRODUCT_PUT = { stock_quantity: "int", manage_stock: "bool", regular_price: "money",
  // AS-SHOP (Assistant shop_change): weight, dimensions, the sale price
  // ("" ends a sale) and the stock status; "" also puts back an empty
  // weight or size on Undo. regular_price never "" (the product would
  // stop being for sale).
  weight: "dec0", dimensions: "dims0", sale_price: "money0", stock_status: "stst" };
// AS-SHOP W3 (Chris 2026-11-29, Mail thread OK): an existing product's
// name, texts, status, categories and tags, on PUT /products/<id> only
// (never on variations); the whole body stays under the 16 KB request cap.
const PRODUCT_TEXT = Object.assign({}, PRODUCT_PUT, { name: "ptitle", description: "phtml", short_description: "phtml",
  status: "pstatus", categories: "pterms", tags: "pterms" });
export const PTEXT_BYTES = 15000;
const TERM_Q = /^[\p{L}\p{N}._-]{1,40}$/u;
// HTML the shop would keep as it is (its key usually has unfiltered_html):
// no active content, no control characters but \n and \t
function okPHtml(v) {
  if (typeof v !== "string" || v.length > 8000 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(v)) return false;
  if (/<\s*\/?\s*(script|iframe|object|embed|style)\b/i.test(v) || /[\s"'\/]on[a-z]+\s*=/i.test(v)) return false;
  const d = v.replace(/&#x0*([0-9a-f]{1,6});?/gi, (m, h) => { const c = parseInt(h, 16); return c < 0x110000 ? String.fromCodePoint(c) : ""; })
    .replace(/&#0*([0-9]{1,7});?/g, (m, n) => { const c = +n; return c < 0x110000 ? String.fromCodePoint(c) : ""; })
    .replace(/&colon;/gi, ":").replace(/&[A-Za-z][A-Za-z0-9]{1,31};?/g, "").replace(/[\s\u0000-\u001f]+/g, "");
  return !/(javascript|vbscript|data):/i.test(d);
}
// Publishing wave P2: a title becomes a DRAFT product, found again by its SKU.
const SKU = /^[A-Za-z0-9_-]{1,40}$/;
const DRAFT_BODY = {
  name: "text", type: "ptype", status: "draft", sku: "sku", regular_price: "money",
  description: "desc", short_description: "desc", weight: "dec", dimensions: "dims",
  virtual: "bool", manage_stock: "bool"
};
// orOS Connect's digest areas (= links/core.js OC_AREAS)
const OC_AREAS = /^(sales|titles|stock|splits|costs|bookstores|dates)(,(sales|titles|stock|splits|costs|bookstores|dates)){0,6}$/;
const VAT_RE = /^[0-9]{9}$/, DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, UID = /^[A-F0-9]{40}$/, MARK = /^[0-9]{1,20}$/,
      SERIES = /^[A-Za-z0-9._-]{1,50}$/, AA = /^[0-9]{1,15}$/, ITYPE = /^[0-9]{1,2}\.[0-9]$/;
const TOL_TYPES = ["1.1", "1.2", "1.3", "2.1", "2.2", "2.3", "5.1", "5.2", "11.1", "11.2", "11.4"];
const TOL_KEYS = ["issuer", "counterpart", "invoiceHeader", "paymentMethods", "invoiceDetails",
                  "taxesTotals", "invoiceSummary", "providerAdditionalInvoiceDetails"];
// Same rule as links/core.js okInvoice: one document, known sections,
// a type orOS issues, ≤ 64 KB.
function okInvoice(v) {
  if (!Array.isArray(v) || v.length !== 1) return false;
  const d = v[0];
  if (!d || typeof d !== "object" || Array.isArray(d)) return false;
  for (const k of Object.keys(d)) if (TOL_KEYS.indexOf(k) < 0) return false;
  const h = d.invoiceHeader;
  if (!h || typeof h !== "object" || TOL_TYPES.indexOf(h.invoiceType) < 0) return false;
  if (!d.issuer || typeof d.issuer !== "object" || !VAT_RE.test(String(d.issuer.vatNumber))) return false;
  let json;
  try { json = JSON.stringify(v); } catch (e) { return false; }
  return json.length <= 64 * 1024;
}
// Email marketing (wave 3): same rules as links/core.js.
const LIM1000 = /^([1-9][0-9]{0,2}|1000)$/, LIM500 = /^([1-9][0-9]?|[1-4][0-9]{2}|500)$/, LIM50 = /^([1-9]|[1-4][0-9]|50)$/,
      CURSOR = /^[A-Za-z0-9._=-]{1,600}$/, DTZ = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{3})?Z$/,
      ML_ST = /^(active|unsubscribed|unconfirmed|bounced|junk)$/, MC_ST = /^(subscribed|unsubscribed|cleaned|pending)$/,
      MC_LISTS_F = /^lists\.id,lists\.name,lists\.stats\.member_count,total_items$/,
      MC_MEMBERS_F = /^members\.email_address,members\.status,members\.merge_fields,members\.language,total_items$/;
// CRMs (wave 4): fixed property lists, opaque page markers; a Pipedrive
// cursor's "+", "/" and "=" travel as %2B, %2F, %3D (the only escapes
// checkExtReq lets through, and only where a pattern allows them).
const LIM100 = /^([1-9]|[1-9][0-9]|100)$/, AFTER = /^[A-Za-z0-9_-]{1,200}$/,
      PD_CURSOR = /^([A-Za-z0-9._=-]|%2B|%2F|%3D){1,800}$/, LIM200 = /^([1-9]|[1-9][0-9]|1[0-9]{2}|200)$/, PER50 = /^([1-9]|[1-4][0-9]|50)$/,
      TR_CARD_F = /^name,desc,due,idList,idLabels,closed,pos$/, TR_LIST_F = /^name,closed,pos$/,
      PF_SYNC = /^(synced|unsynced|all)$/, PF_SEARCH = /^[A-Za-z0-9._+-]{1,60}$/,
      PF_ORDER = /^(draft|pending|failed|canceled|inprocess|onhold|partial|fulfilled|archived)$/,
      HS_CO_F = /^name,domain,phone,address,city,zip,country,industry$/,
      HS_CT_F = /^firstname,lastname,email,phone,jobtitle$/,
      HS_DL_F = /^dealname,amount,dealstage,pipeline,closedate,deal_currency_code,closed_lost_reason$/,
      PD_DST = /^(open|won|lost)(,(open|won|lost)){0,2}$/, BOOL = /^(true|false)$/,
      TXN = /^txn_[A-Za-z0-9]{1,250}$/, UNIX = /^[0-9]{9,11}$/,
      IN_ACTIVE = /^active$/;
// Odoo (wave 4D): same fixed bodies as links/core.js ODOO
const DB_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;
const ODOO_J = {
  co_f: JSON.stringify(["partner_id"]),
  pt_dom: JSON.stringify([["user_ids", "=", false]]),
  pt_f: JSON.stringify(["id", "name", "is_company", "parent_id", "type", "email", "phone", "website", "street", "street2", "zip", "city", "country_id", "vat", "function"]),
  ld_dom: JSON.stringify([["type", "=", "opportunity"], ["active", "in", [true, false]]]),
  ld_f: JSON.stringify(["id", "name", "partner_id", "expected_revenue", "probability", "active", "date_deadline", "date_closed", "lost_reason_id", "company_currency"]),
  ord: JSON.stringify("id"),
  // Notion: search lists pages (wave 6D) or databases (wave 6E)
  nt_flt: JSON.stringify({ property: "object", value: "page" }),
  nt_dbf: JSON.stringify({ property: "object", value: "database" })
};
const NT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL_RE = /^[^\s@<>"',;:\\\/()\[\]]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,63}$/;
const okEmail = (v) => typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v);
const okName = (v) => typeof v === "string" && v.length <= 120 && !/[\u0000-\u001f\u007f]/.test(v);
function onlyKeys(o, ks) {
  return !!o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every((k) => ks.indexOf(k) >= 0);
}
const listOf = (v, min, max, fn) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(fn);
// RS-CTR: Revenue Splitter's contracts list (same as links/core.js okRsCtr)
const RS_ID = /^[A-Za-z0-9_-]{1,64}$/, RS_DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
      RS_FMT = ["print", "ebook", ""], RS_ST = ["on", "soon", "ended", "ended_by_agreement"],
      RS_CTR_KEYS = ["id", "ben", "title", "fmt", "from", "to", "state", "renewed"],
      RS_RQ_Q = /^(new|oros|closed|all)$/, RS_MAX = 2000, RS_BYTES = 1000000;
const rsText = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !/[\u0000-\u001f\u007f<>]/.test(v);
const RS_RENEWAL = ["on", "prev_to", "to"];
// RS-CTR: Revenue Splitter 1.14.2's contracts routes and key (= links/core.js)
// CD-1 (1.31.0): the creator details requests and the prefill take it too
const RS_ROUTE = /^\/rs\/(contract(s|-requests)|profile-requests|production|details(-requests)?)(\/|\?|$)/, RS_KEY = /^rsc_[A-Za-z0-9_-]{16,128}$/;
function rsRoute(p, path) { return p === "woo" && typeof path === "string" && RS_ROUTE.test(path); }
// RS-PF W2 (Revenue Splitter 1.18.0): a creator's photo, binary. Only
// JPEG, PNG or WebP by its first bytes (never the shop's Content-Type),
// at most imgOut, alone in its call; larger only straight to the shop.
const RS_PHOTO = /^\/rs\/profile-requests\/[A-Za-z0-9_-]{1,64}\/photo$/;
function rsPhoto(p, path) { return p === "woo" && typeof path === "string" && RS_PHOTO.test(path); }
export function photoType(u8) {
  if (!u8 || u8.length < 12) return "";
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((v, i) => u8[i] === v)) return "image/png";
  const at = (o, s) => [...s].every((c, i) => u8[o + i] === c.charCodeAt(0));
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  return "";
}
function okRsCtr(x) {
  if (!onlyKeys(x, RS_CTR_KEYS.concat("renewals")) || !RS_CTR_KEYS.every((k) => Object.prototype.hasOwnProperty.call(x, k))) return false;
  if (typeof x.id !== "string" || !RS_ID.test(x.id) || !rsText(x.ben, 200) || !rsText(x.title, 200)) return false;
  if (RS_FMT.indexOf(x.fmt) < 0 || RS_ST.indexOf(x.state) < 0) return false;
  if (typeof x.from !== "string" || !RS_DAY.test(x.from)) return false;
  if (x.to !== "" && !(typeof x.to === "string" && RS_DAY.test(x.to))) return false;
  if (!listOf(x.renewed, 0, 50, (d) => typeof d === "string" && RS_DAY.test(d))) return false;
  // 1.14.2: each renewal's day, the end before it and the new end
  return x.renewals === undefined || listOf(x.renewals, 0, 50, (e) =>
    onlyKeys(e, RS_RENEWAL) && RS_RENEWAL.every((k) => typeof e[k] === "string" && RS_DAY.test(e[k])));
}
// RS-PF / RS-PROD (Revenue Splitter 1.18.0, = links/core.js rsLong, okRsWork)
const rsLong = (v, max) => typeof v === "string" && v.length <= max && !/[\u0000-\u0009\u000b-\u001f\u007f<>]/.test(v);
const RS_WORK_KEYS = ["id", "ben", "title", "phase", "since", "release", "note"], RS_WORKS = 500;
// AP-FLOW (RS 1.21.0, v 2): the publisher's own steps per board (= links/core.js)
const RS_WORK2_KEYS = ["id", "ben", "title", "flow", "step", "since", "release", "note", "products"];
const RS_STEP_KEYS = ["id", "name", "name_en", "about", "about_en"], RS_FLOWS = 50, RS_STEPS = 60;
const rsDay = (v) => typeof v === "string" && RS_DAY.test(v);
const hasK = (x, k) => Object.prototype.hasOwnProperty.call(x, k);
function okRsStep(x) {
  if (!onlyKeys(x, RS_STEP_KEYS) || !RS_STEP_KEYS.every((k) => hasK(x, k))) return false;
  return typeof x.id === "string" && RS_ID.test(x.id) && rsText(x.name, 80) && (x.name_en === "" || rsText(x.name_en, 80)) &&
    rsLong(x.about, 600) && rsLong(x.about_en, 600);
}
// CD-1 (RS 1.31.0): the Author Portal's creator details fields (= links/core.js okRsDtItem)
const RS_DT_KEYS = ["birth_date", "first_name", "last_name", "father_name", "street", "city", "area", "postcode", "phone_land",
  "phone_mobile", "viber", "occupation", "afm", "doy", "pay_method", "iban", "bank", "iban_holder", "iris", "pay_note",
  "reg_nlg", "reg_biblionet", "reg_osdel", "reg_goodreads", "facebook", "instagram", "tiktok", "youtube", "spotify",
  "other_social", "website", "newsletter"], RS_DT_MAX = 2000;
function okRsDtItem(x) {
  if (!onlyKeys(x, ["ben", "fields"]) || !rsText(x.ben, 200)) return false;
  const f = x.fields;
  if (!f || typeof f !== "object" || Array.isArray(f)) return false;
  const ks = Object.keys(f);
  return ks.length > 0 && ks.length <= RS_DT_KEYS.length && ks.every((k) => RS_DT_KEYS.includes(k) && rsText(f[k], 500));
}
function okRsFlow(x) {
  if (!onlyKeys(x, ["id", "steps"]) || typeof x.id !== "string" || !RS_ID.test(x.id) || !listOf(x.steps, 1, RS_STEPS, okRsStep)) return false;
  return new Set(x.steps.map((s) => s.id)).size === x.steps.length;
}
function okRsWork(x) {
  const v2 = !!x && typeof x === "object" && hasK(x, "flow"), keys = v2 ? RS_WORK2_KEYS : RS_WORK_KEYS;
  if (!onlyKeys(x, keys) || !keys.every((k) => hasK(x, k))) return false;
  if (typeof x.id !== "string" || !RS_ID.test(x.id) || !rsText(x.ben, 200) || !rsText(x.title, 200)) return false;
  if (v2) {
    if (typeof x.flow !== "string" || !RS_ID.test(x.flow) || typeof x.step !== "string" || !RS_ID.test(x.step)) return false;
    if (!listOf(x.products, 0, 5, (p) => Number.isInteger(p) && p > 0)) return false;
  } else if (!Number.isInteger(x.phase) || x.phase < 1 || x.phase > 7) return false;
  if (!rsDay(x.since) || !(x.release === "" || rsDay(x.release))) return false;
  return rsLong(x.note, 1000);
}
// AS-ML: a campaign draft's one email: subject, sender, HTML (≤ 100,000 characters)
function mlText(v, max) { return typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v); }
function okMlEmail(x) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  if (!("subject" in x) || !("from_name" in x) || !("from" in x)) return false;
  return Object.keys(x).every((k) => {
    if (k === "subject" || k === "from_name") return mlText(x[k], 255);
    if (k === "from") return okEmail(x[k]);
    if (k === "content") return typeof x[k] === "string" && x[k].length > 0 && x[k].length <= 100000;
    return false;
  });
}
function okMlItem(x) {
  if (!onlyKeys(x, ["method", "path", "body"]) || x.method !== "POST" || x.path !== "api/subscribers") return false;
  const b = x.body;
  if (!onlyKeys(b, ["email", "fields", "groups", "status"]) || !okEmail(b.email)) return false;
  if (b.fields !== undefined && !(onlyKeys(b.fields, ["name"]) && (b.fields.name === undefined || okName(b.fields.name)))) return false;
  if (b.groups !== undefined && !listOf(b.groups, 1, 1, (g) => typeof g === "string" && /^[0-9]{1,20}$/.test(g))) return false;
  return b.status === undefined || b.status === "unsubscribed";
}
function okMcMember(x) {
  if (!onlyKeys(x, ["email_address", "status", "merge_fields", "language"]) || !okEmail(x.email_address)) return false;
  if (x.status !== "subscribed" && x.status !== "unsubscribed") return false;
  if (x.merge_fields !== undefined && !(onlyKeys(x.merge_fields, ["FNAME"]) && (x.merge_fields.FNAME === undefined || okName(x.merge_fields.FNAME)))) return false;
  return x.language === undefined || x.language === "en" || x.language === "el";
}
function okBvRow(x) {
  if (!onlyKeys(x, ["email", "attributes"]) || !okEmail(x.email)) return false;
  return x.attributes === undefined || (onlyKeys(x.attributes, ["FIRSTNAME"]) && (x.attributes.FIRSTNAME === undefined || okName(x.attributes.FIRSTNAME)));
}
// Enable Banking (Budget BK-2): same shapes as links/core.js
const EB_UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const EB_CTY = /^[A-Z]{2}$/, EB_PSU = /^(personal|business)$/, EB_SVC = /^AIS$/, EB_TST = /^(BOOK|PDNG)$/,
      EB_DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, EB_CK = /^([A-Za-z0-9._~-]|%2B|%2F|%3D){1,1000}$/;
const EB_REDIRECTS = ["https://useoros.online/budget/bankback.html"];
// PayPal (Budget BK-3): same shapes as links/core.js
const PP_KEY = /^[A-Za-z0-9_-]{40,128}$/,
      PP_DT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}-0000$/,
      PP_FIELDS = /^(all|transaction_info,payer_info,cart_info)$/, PP_SIZE = /^([1-9]|[1-9][0-9]|[1-4][0-9][0-9]|500)$/,
      PP_YN = /^(Y|N)$/, PP_TOKEN = /^[A-Za-z0-9._~+\/=-]{20,4096}$/, PP_PG = /^([1-9][0-9]{0,2}|1000)$/;
// start_date ≤ end_date, at most 31 days apart (PayPal refuses more)
function ppRange(q) {
  const s = Date.parse(String(q.start_date || "").replace(/-0000$/, "Z")), e = Date.parse(String(q.end_date || "").replace(/-0000$/, "Z"));
  return isFinite(s) && isFinite(e) && s <= e && e - s <= 31 * 86400000;
}
function okEbVal(kind, v) {
  const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  if (kind === "ebacc") return obj(v) && Object.keys(v).length === 1 && typeof v.valid_until === "string" &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$/.test(v.valid_until);
  if (kind === "ebasp") return obj(v) && Object.keys(v).length === 2 && typeof v.name === "string" && v.name.length > 0 &&
    v.name.length <= 120 && !/[\u0000-\u001f\u007f]/.test(v.name) && typeof v.country === "string" && EB_CTY.test(v.country);
  if (kind === "ebstate") return typeof v === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(v);
  if (kind === "ebredir") return EB_REDIRECTS.indexOf(v) >= 0;
  if (kind === "ebpsu") return typeof v === "string" && EB_PSU.test(v);
  if (kind === "ebcode") return typeof v === "string" && /^[A-Za-z0-9._~-]{1,512}$/.test(v);
  return false;
}
// Newsletter N1: a coupon (same shape as links/core.js okCoupon)
const CPN_CODE = /^[A-Za-z0-9_-]{3,40}$/, CPN_EXP = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T23:59:59$/;
const CPN_KEYS = ["code", "discount_type", "amount", "date_expires", "minimum_amount", "individual_use",
                  "usage_limit", "usage_limit_per_user", "email_restrictions", "description"];
function okCoupon(x) {
  if (!onlyKeys(x, CPN_KEYS)) return false;
  if (typeof x.code !== "string" || !CPN_CODE.test(x.code)) return false;
  if (x.discount_type !== "percent" && x.discount_type !== "fixed_cart") return false;
  if (typeof x.amount !== "string" || !/^[0-9]{1,6}(\.[0-9]{1,2})?$/.test(x.amount) || !(+x.amount > 0)) return false;
  if (x.discount_type === "percent" && +x.amount > 100) return false;
  if (typeof x.date_expires !== "string" || !CPN_EXP.test(x.date_expires)) return false;
  if (x.minimum_amount !== undefined && !(typeof x.minimum_amount === "string" && /^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(x.minimum_amount))) return false;
  if (x.individual_use !== undefined && x.individual_use !== true && x.individual_use !== false) return false;
  if (x.usage_limit !== undefined && !(Number.isInteger(x.usage_limit) && x.usage_limit >= 1 && x.usage_limit <= 100000)) return false;
  if (x.usage_limit_per_user !== undefined && !(Number.isInteger(x.usage_limit_per_user) && x.usage_limit_per_user >= 1 && x.usage_limit_per_user <= 100)) return false;
  if (x.email_restrictions !== undefined && !listOf(x.email_restrictions, 1, 1, okEmail)) return false;
  return x.description === undefined || (typeof x.description === "string" && x.description.length <= 200 && !/[\u0000-\u001f\u007f]/.test(x.description));
}
// AS-BF (Assistant wave 6b, AH-4b): Buffer's GraphQL API, the same three
// queries as links/core.js (organizations, channels, one post saved as a
// DRAFT); the text is one JSON string literal written as JSON.stringify
// writes it (≤ 3,000 characters), so it cannot end early.
const BF_ACCOUNT = "query{account{organizations{id name}}}";
const BF_CHANNELS = /^query\{channels\(input:\{organizationId:"[a-f0-9]{24}"\}\)\{id name service\}\}$/;
const BF_DRAFT = /^mutation\{createPost\(input:\{channelId:"[a-f0-9]{24}",text:("[\s\S]*"),schedulingType:automatic,mode:addToQueue,saveToDraft:true\}\)\{\.\.\. on PostActionSuccess\{post\{id\}\} \.\.\. on MutationError\{message\}\}\}$/;
function okBfQuery(q) {
  if (typeof q !== "string" || q.length > 20000) return false;
  if (q === BF_ACCOUNT || BF_CHANNELS.test(q)) return true;
  const m = BF_DRAFT.exec(q);
  if (!m) return false;
  let t;
  try { t = JSON.parse(m[1]); } catch (e) { return false; }
  return typeof t === "string" && t.trim().length > 0 && t.length <= 3000 && JSON.stringify(t) === m[1];
}
// AIQ-1 (AI usage): Cloudflare Workers AI's neurons of one day, the same
// query as links/core.js and aiquota.js, compared as a string (no other
// operation, no normalising); the variables are exactly { a, d }: the
// 32-hex account id and a real calendar day. The token is the caller's,
// for this call only: never one of the relay's own.
export const CF_Q = "query($a:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){aiInferenceAdaptiveGroups(limit:100,filter:{date:$d}){sum{totalNeurons}}}}}";
function okCfDay(d) {
  if (typeof d !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d)) return false;
  const t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return new Date(t).toISOString().slice(0, 10) === d;
}
function okCfVars(v) {
  return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 2 &&
    Object.prototype.hasOwnProperty.call(v, "a") && Object.prototype.hasOwnProperty.call(v, "d") &&
    typeof v.a === "string" && /^[0-9a-f]{32}$/.test(v.a) && okCfDay(v.d);
}
const WHOLE = {
  cfq: (b) => "query" in b && "variables" in b,   // AIQ-1
  bfq: (b) => "query" in b,   // AS-BF
  // AS-ML: a campaign draft names itself, its type and its one email
  mlcamp: (b) => "name" in b && "type" in b && "emails" in b,
  // Production Ledger 1.3+: the fields each write needs
  plrate: (b) => "key" in b && "from" in b && "net" in b,
  plpromo: (b) => "product_id" in b && "date" in b,
  plsale: (b) => "date" in b && "event" in b && "payment" in b && "lines" in b,
  // Revenue Splitter's contracts: all three parts, unique ids, ≤ 1 MB (UTF-8)
  rsc: (b) => "v" in b && "sent" in b && "contracts" in b &&
    new Set(b.contracts.map((x) => x.id)).size === b.contracts.length &&
    new TextEncoder().encode(JSON.stringify(b)).length <= RS_BYTES,
  rsrq: (b) => Object.keys(b).length === 1,
  // RS-PF: "oros" alone; done / declined may carry the creator's reply
  rspf: (b) => "state" in b && (b.state !== "oros" || Object.keys(b).length === 1),
  // CD-1: a details request: "oros" alone; applied / declined may carry the reply
  rsdt: (b) => "state" in b && (b.state !== "oros" || Object.keys(b).length === 1),
  // CD-1: the prefill says whether it is a dry run; one item per name, ≤ 1 MB (UTF-8)
  rsdi: (b) => "items" in b && "dry_run" in b && new Set(b.items.map((x) => x.ben)).size === b.items.length &&
    new TextEncoder().encode(JSON.stringify(b)).length <= RS_BYTES,
  // RS-PROD: all three parts, unique ids, ≤ 1 MB (UTF-8)
  // AP-FLOW v 2: flows too (unique ids), each work in a flow and a step it names
  rsp: (b) => "v" in b && "sent" in b && "works" in b && (b.v === 2) === ("flows" in b) &&
    new Set(b.works.map((x) => x.id)).size === b.works.length &&
    (b.v !== 2 || (new Set(b.flows.map((f) => f.id)).size === b.flows.length &&
      b.works.every((w) => b.flows.some((f) => f.id === w.flow && f.steps.some((s) => s.id === w.step))))) &&
    b.works.every((w) => (b.v === 2) === ("flow" in w)) &&
    new TextEncoder().encode(JSON.stringify(b)).length <= RS_BYTES,
  // "subscribed" only for new addresses: never over someone who left
  mcbatch: (b) => Array.isArray(b.members) && !(b.members.some((x) => x.status === "subscribed") && b.update_existing !== false),
  // Odoo: the fixed filter and fields must be there (without them
  // search_read reads every field of every record)
  odco: (b) => "fields" in b,
  odq: (b) => "domain" in b && "fields" in b && "order" in b,
  // Notion: search only with the "pages" filter
  ntq: (b) => "filter" in b,
  // WooCommerce: a new product only as a draft, always with a name
  wdraft: (b) => b.status === "draft" && "name" in b,
  // AS-SHOP W3: a product's texts, all together under the request cap
  wtext: (b) => new TextEncoder().encode(JSON.stringify(b)).length <= PTEXT_BYTES,
  // Enable Banking: a consent request always names all its parts
  ebauth: (b) => "access" in b && "aspsp" in b && "state" in b && "redirect_url" in b
};
const ORDER_ST = ["pending", "processing", "on-hold", "completed", "cancelled", "refunded", "failed"];

// Time trackers (Timesheet T5): days, timestamps, ids
const TT_ISOZ = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/, TT_LDT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$/,
      TT_HEX24 = "[0-9a-f]{24}", TT_TRUE = /^true$/, TT_PER2000 = /^([1-9][0-9]{0,2}|1[0-9]{3}|2000)$/;
export const PLATFORMS = {
  woo: {
    root: "/wp-json/wc/v3",
    keys: { ck: /^ck_[a-f0-9]{40}$/, cs: /^cs_[a-f0-9]{40}$/ },
    auth: (b) => (b.rsk ? ["X-RS-Key", b.rsk] : ["Authorization", "Basic " + btoa(b.ck + ":" + b.cs)]),
    allow: [
      ["GET", /^\/system_status$/, null, null],
      ["GET", /^\/products$/, q({ status: WORDS, type: WORDS, modified_after: DT, sku: SKU }), null],
      ["GET", /^\/products\/[0-9]{1,12}$/, null, null],
      ["GET", /^\/products\/[0-9]{1,12}\/variations$/, q(null), null],
      ["POST", /^\/products$/, null, DRAFT_BODY, "wdraft"],
      ["GET", /^\/settings\/products\/woocommerce_(weight|dimension)_unit$/, null, null],
      ["PUT", /^\/products\/[0-9]{1,12}$/, null, PRODUCT_TEXT, "wtext"],
      // AS-SHOP W3: the shop's categories and tags, to name them by id
      ["GET", /^\/products\/(categories|tags)$/, { page: NUM, per_page: PER, search: TERM_Q }, null],
      ["PUT", /^\/products\/[0-9]{1,12}\/variations\/[0-9]{1,12}$/, null, PRODUCT_PUT],
      ["GET", /^\/orders$/, q({ status: WORDS, after: DT, modified_after: DT }), null],
      ["GET", /^\/orders\/[0-9]{1,12}$/, null, null],
      ["PUT", /^\/orders\/[0-9]{1,12}$/, null, { status: "status" }],
      ["POST", /^\/orders\/[0-9]{1,12}\/notes$/, null, { note: "text", customer_note: "bool" }],
      // Newsletter wave E4: the shop's customers become subscribers
      ["GET", /^\/customers$/, q({ role: /^(all|customer)$/ }), null],
      ["GET", /^\/data\/currencies\/current$/, null, null],
      // Shop (SHOP-1): WooCommerce's own reports (every shop) and orOS
      // Connect 1.4+'s read-only digest of the shop's figures, read only
      ["GET", /^\/reports\/(sales|top_sellers)$/, { date_min: DAY, date_max: DAY }, null],
      ["GET", /^\/oros\/status$/, null, null],
      ["GET", /^\/oros\/digest$/, { areas: OC_AREAS, fresh: /^1$/ }, null],
      // partner card W6: Revenue Splitter 1.11+ (noxpress), read only
      ["GET", /^\/rs\/balances$/, null, null],
      ["GET", /^\/rs\/report$/, { date_start: DAY, date_end: DAY }, null],
      // GL-SYNC2: Revenue Splitter 1.25's copies register (no name in the
      // URL: the card picks its own) and Trade Accounts 1.13's consignments
      ["GET", /^\/rs\/copies$/, { date_start: DAY, date_end: DAY }, null],
      ["GET", /^\/tra\/consignments$/, { state: /^(all|open|overdue|closed)$/ }, null],
      // RS-CTR: Revenue Splitter 1.14+ contracts and renewal requests
      ["GET", /^\/rs\/contracts$/, null, null],
      ["POST", /^\/rs\/contracts$/, null, { v: "rsv", sent: "rsday", contracts: "rsctrs" }, "rsc"],
      ["GET", /^\/rs\/contract-requests$/, { state: RS_RQ_Q }, null],
      ["POST", /^\/rs\/contract-requests\/[A-Za-z0-9_-]{1,64}$/, null, { state: "rsrqst" }, "rsrq"],
      // RS-PF / RS-PROD (1.18.0): page and author-copy requests, production stage
      ["GET", /^\/rs\/profile-requests$/, { state: RS_RQ_Q }, null],
      ["POST", /^\/rs\/profile-requests\/[A-Za-z0-9_-]{1,64}$/, null, { state: "rspfst", reply: "rsreply" }, "rspf"],
      // CD-1 (1.31.0): creator details requests (read, "oros", then
      // "applied" / "declined" with a reply) and the prefill
      ["GET", /^\/rs\/details-requests$/, { state: RS_RQ_Q }, null],
      // keys=1 is required: only which keys are filled, never the values
      ["GET", /^\/rs\/details$/, { keys: /^1$/ }, null, null, function (q) { return q.keys === "1"; }],
      ["POST", /^\/rs\/details-requests\/[A-Za-z0-9_-]{1,64}$/, null, { state: "rsdtst", reply: "rsreply" }, "rsdt"],
      ["POST", /^\/rs\/details$/, null, { items: "rsdtitems", overwrite: "bool", dry_run: "bool" }, "rsdi"],
      // RS-PF W2: the creator's new photo, GET alone in its call, no query
      ["GET", RS_PHOTO, null, null],
      ["GET", /^\/rs\/production$/, null, null],
      ["POST", /^\/rs\/production$/, null, { v: "rspv", sent: "rsday", works: "rsworks", flows: "rsflows" }, "rsp"],
      // Budget «Εκδόσεις»: Production Ledger 1.0+ (noxpress), read only
      ["GET", /^\/pl\/records$/, { from: DAY, to: DAY, page: NUM, per_page: /^([1-9][0-9]?|[1-4][0-9]{2}|500)$/ }, null],
      // Publishing «Cost & result» (P15): Production Ledger 1.1+'s report per product, read only
      ["GET", /^\/pl\/report$/, { from: DAY, to: DAY }, null],
      // Publishing «Title analysis» (P16): Production Ledger 1.3+, read and three typed writes
      ["GET", /^\/pl\/analysis$/, { from: DAY, to: DAY }, null],
      ["GET", /^\/pl\/rates$/, null, null],
      ["POST", /^\/pl\/rates$/, null, { key: "plkey", from: "plday", net: "plnet", vat_rate: "plvat", label: "pl80", supplier: "pl120", invoice: "pl60", note: "pl200" }, "plrate"],
      ["POST", /^\/pl\/promo-apply$/, null, { product_id: "plpid", date: "plday", dry_run: "bool" }, "plpromo"],
      ["POST", /^\/pl\/event-sale$/, null, { date: "plday", event: "pl120", payment: "plpay", lines: "pllines", note: "pl300", dry_run: "bool" }, "plsale"],
      // Newsletter N1: coupons, looked up by code and created (never changed or deleted)
      ["GET", /^\/coupons$/, { code: CPN_CODE }, null],
      ["POST", /^\/coupons\/batch$/, null, { create: "cpns" }]
    ]
  },
  tol: {
    root: "/api/v1/Provider",
    once: true,
    env: { test: "provider-dev.timologisi.online", live: "provider.timologisi.online" },
    keys: { key: /^[A-Za-z0-9._~+\/=-]{16,200}$/ },
    auth: (b) => ["API-KEY", b.key],
    allow: [
      ["GET", /^\/GetCreditsBalance$/, null, null],
      ["GET", /^\/RequestTransmittedDocs$/, {
        issuerVatNumber: VAT_RE, issuedFrom: DAY, issuedTo: DAY, uid: UID, invoiceMark: MARK,
        series: SERIES, aa: AA, invoiceType: ITYPE, branch: NUM
      }, null],
      ["POST", /^\/SendInvoices$/, null, { invoice: "tolinv" }]
    ]
  },
  mlite: {
    root: "/api",
    host: "connect.mailerlite.com",
    keys: { key: /^[A-Za-z0-9._-]{20,2000}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/groups$/, { limit: LIM1000, page: NUM }, null],
      ["GET", /^\/groups\/[0-9]{1,20}\/subscribers$/, { "filter[status]": ML_ST, limit: LIM1000, cursor: CURSOR }, null],
      ["POST", /^\/batch$/, null, { requests: "mlbatch" }],
      // AS-ML (Assistant wave 6b): a campaign DRAFT, never scheduled or sent
      ["POST", /^\/campaigns$/, null, { name: "mlcname", type: "mlctype", emails: "mlcemails", groups: "mlcgroups" }, "mlcamp"]
    ]
  },
  mchimp: {
    root: "/3.0",
    // the data centre is the key's suffix ("…-us21")
    hostOf: (b) => { const m = /-([a-z]{2,4}[0-9]{1,3})$/.exec(b.key || ""); return m ? m[1] + ".api.mailchimp.com" : ""; },
    keys: { key: /^[a-f0-9]{32}-[a-z]{2,4}[0-9]{1,3}$/ },
    auth: (b) => ["Authorization", "Basic " + btoa("oros:" + b.key)],
    allow: [
      ["GET", /^\/ping$/, null, null],
      ["GET", /^\/lists$/, { count: LIM1000, offset: NUM, fields: MC_LISTS_F }, null],
      ["GET", /^\/lists\/[a-z0-9]{1,20}\/members$/, { count: LIM1000, offset: NUM, status: MC_ST, since_last_changed: DTZ, fields: MC_MEMBERS_F }, null],
      ["POST", /^\/lists\/[a-z0-9]{1,20}$/, null, { members: "mcmembers", update_existing: "bool" }, "mcbatch"]
    ]
  },
  brevo: {
    root: "/v3",
    host: "api.brevo.com",
    keys: { key: /^xkeysib-[A-Za-z0-9-]{20,200}$/ },
    auth: (b) => ["api-key", b.key],
    allow: [
      ["GET", /^\/account$/, null, null],
      ["GET", /^\/contacts\/lists$/, { limit: LIM50, offset: NUM }, null],
      ["GET", /^\/contacts\/lists\/[0-9]{1,12}\/contacts$/, { limit: LIM500, offset: NUM, modifiedSince: DTZ }, null],
      ["POST", /^\/contacts\/import$/, null, { jsonBody: "bvrows", listIds: "bvlist", updateExistingContacts: "bool", emptyContactsAttributes: "bool" }],
      ["POST", /^\/contacts\/lists\/[0-9]{1,12}\/contacts\/remove$/, null, { emails: "emails" }]
    ]
  },
  // CRMs (wave 4), read-only
  hubspot: {
    root: "",
    host: "api.hubapi.com",
    keys: { key: /^pat-[a-z0-9]{2,6}-[A-Za-z0-9-]{20,120}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/crm\/v3\/pipelines\/deals$/, null, null],
      ["GET", /^\/crm\/v3\/objects\/companies$/, { limit: LIM100, after: AFTER, properties: HS_CO_F }, null],
      ["GET", /^\/crm\/v3\/objects\/contacts$/, { limit: LIM100, after: AFTER, properties: HS_CT_F, associations: /^companies$/ }, null],
      ["GET", /^\/crm\/v3\/objects\/deals$/, { limit: LIM100, after: AFTER, properties: HS_DL_F, associations: /^companies,contacts$/ }, null]
    ]
  },
  pdrive: {
    root: "/api/v2",
    host: "api.pipedrive.com",
    keys: { key: /^[a-f0-9]{40}$/ },
    auth: (b) => ["x-api-token", b.key],
    allow: [
      ["GET", /^\/stages$/, { limit: LIM500, cursor: PD_CURSOR }, null],
      ["GET", /^\/organizations$/, { limit: LIM500, cursor: PD_CURSOR }, null],
      ["GET", /^\/persons$/, { limit: LIM500, cursor: PD_CURSOR }, null],
      ["GET", /^\/deals$/, { limit: LIM500, cursor: PD_CURSOR, status: PD_DST }, null],
      ["GET", /^\/activities$/, { limit: LIM500, cursor: PD_CURSOR, done: BOOL }, null]
    ]
  },
  // Bank accounts (Budget BK-2), read-only: Enable Banking with the
  // person's own application. The key is a short-lived JWT signed on the
  // person's device; the private key never comes here.
  ebank: {
    root: "",
    host: "api.enablebanking.com",
    once: true,                     // POST /auth and /sessions travel alone, never retried
    keys: { key: /^[A-Za-z0-9_-]{10,1000}\.[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,1400}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/application$/, null, null],
      ["GET", /^\/aspsps$/, { country: EB_CTY, psu_type: EB_PSU, service: EB_SVC }, null],
      ["POST", /^\/auth$/, null, { access: "ebacc", aspsp: "ebasp", state: "ebstate", redirect_url: "ebredir", psu_type: "ebpsu" }, "ebauth"],
      ["POST", /^\/sessions$/, null, { code: "ebcode" }, null],
      ["GET", new RegExp("^\\/sessions\\/" + EB_UUID + "$"), null, null],
      ["GET", new RegExp("^\\/accounts\\/" + EB_UUID + "\\/balances$"), null, null],
      ["GET", new RegExp("^\\/accounts\\/" + EB_UUID + "\\/transactions$"), { date_from: EB_DAY, date_to: EB_DAY, continuation_key: EB_CK, transaction_status: EB_TST }, null]
    ]
  },
  // PayPal Business (Budget BK-3), read-only: the person's own REST app.
  // PayPal hands a token only for the Client ID + Secret (client
  // credentials), so the relay asks for one at the start of each call and
  // keeps it nowhere; the token can only reach the allowlist below.
  paypal: {
    root: "",
    host: "api-m.paypal.com",
    keys: { key: PP_KEY, token: PP_KEY },
    tokenOf: async (b, fetchFn, signal) => {
      const res = await fetchFn("https://api-m.paypal.com/v1/oauth2/token", {
        method: "POST", redirect: "manual", signal,
        headers: { Authorization: "Basic " + btoa(b.key + ":" + b.token), "Content-Type": "application/x-www-form-urlencoded",
                   Accept: "application/json", "User-Agent": "orOS-Connect/1.0 (+https://useoros.online)" },
        body: "grant_type=client_credentials"
      });
      // never PayPal's error body: only its status and a fixed code
      const text = res.status === 200 ? await readCapped(res, 8192) : null;
      if (text === null) {
        try { if (res.body) await res.body.cancel(); } catch (e) {}
        return res.status >= 400 && res.status < 500 ? { status: res.status, err: "auth" } : { status: res.status === 200 ? 502 : res.status, err: "network" };
      }
      let j = null;
      try { j = JSON.parse(text); } catch (e) {}
      const tok = j && typeof j.access_token === "string" && PP_TOKEN.test(j.access_token) ? j.access_token : "";
      return tok ? { auth: ["Authorization", "Bearer " + tok] } : { status: 502, err: "network" };
    },
    allow: [
      ["GET", /^\/v1\/reporting\/transactions$/, { start_date: PP_DT, end_date: PP_DT, fields: PP_FIELDS, page_size: PP_SIZE, page: PP_PG, balance_affecting_records_only: PP_YN }, null, null, ppRange]
    ]
  },
  // Payments (wave 4B), read-only: a restricted key (rk_) only
  stripe: {
    root: "/v1",
    host: "api.stripe.com",
    keys: { key: /^rk_(live|test)_[A-Za-z0-9]{20,250}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/balance$/, null, null],
      ["GET", /^\/balance_transactions$/, { limit: LIM100, starting_after: TXN, "created[gte]": UNIX, "created[lt]": UNIX }, null]
    ]
  },
  // Invoice Ninja (wave 4C): the person's own install (or invoicing.co),
  // read-only; host checked like WooCommerce's
  ininja: {
    root: "/api/v1",
    keys: { key: /^[A-Za-z0-9]{32,128}$/ },
    auth: (b) => ["X-API-TOKEN", b.key],
    extra: { "X-Requested-With": "XMLHttpRequest" },
    allow: [
      ["GET", /^\/statics$/, null, null],
      ["GET", /^\/clients$/, { per_page: PER, page: NUM, status: IN_ACTIVE }, null],
      ["GET", /^\/payments$/, { per_page: PER, page: NUM }, null]
    ]
  },
  // Odoo (wave 4D): the person's own install (or <name>.odoo.com), JSON-2
  // API; host checked like WooCommerce's. Only search_read, so these
  // POSTs read and may run side by side.
  odoo: {
    root: "/json/2",
    db: true,
    reads: true,
    keys: { key: /^[A-Za-z0-9_-]{20,128}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    extraOf: (b) => (b.db ? { "X-Odoo-Database": b.db } : {}),
    allow: [
      ["POST", /^\/res\.company\/search_read$/, null, { fields: "=co_f", limit: "olim" }, "odco"],
      ["POST", /^\/res\.partner\/search_read$/, null, { domain: "=pt_dom", fields: "=pt_f", limit: "olim", offset: "ooff", order: "=ord" }, "odq"],
      ["POST", /^\/crm\.lead\/search_read$/, null, { domain: "=ld_dom", fields: "=ld_f", limit: "olim", offset: "ooff", order: "=ord" }, "odq"]
    ]
  },
  // Productivity (wave 6A), read-only: Todoist's projects and open tasks
  todoist: {
    root: "/api/v1",
    host: "api.todoist.com",
    keys: { key: /^[A-Fa-f0-9]{40}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/projects$/, { limit: LIM200, cursor: PD_CURSOR }, null],
      ["GET", /^\/tasks$/, { limit: LIM200, cursor: PD_CURSOR }, null]
    ]
  },
  // Wave 6B, read-only: Trello boards, GitHub issues → Kanban
  trello: {
    root: "/1",
    host: "api.trello.com",
    keys: { key: /^[A-Fa-f0-9]{32}$/, token: /^[A-Za-z0-9]{64,100}$/ },
    auth: (b) => ["Authorization", 'OAuth oauth_consumer_key="' + b.key + '", oauth_token="' + b.token + '"'],
    allow: [
      ["GET", /^\/members\/me\/boards$/, { filter: /^open$/, fields: /^name$/ }, null],
      ["GET", /^\/boards\/[0-9a-f]{24}$/, { fields: /^name$/, lists: /^open$/, cards: /^open$/, labels: /^all$/, checklists: /^all$/,
        card_fields: TR_CARD_F, list_fields: TR_LIST_F }, null]
    ]
  },
  github: {
    root: "",
    host: "api.github.com",
    keys: { key: /^(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,255})$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    extra: { "X-GitHub-Api-Version": "2022-11-28" },
    allow: [
      ["GET", /^\/user\/repos$/, { per_page: PER, page: NUM, sort: /^updated$/ }, null],
      ["GET", /^\/repos\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}\/issues$/, { state: /^(open|all)$/, per_page: PER, page: NUM }, null],
      // the open issues assigned to the token's owner, across repositories (wave 6G, To-Do)
      ["GET", /^\/issues$/, { filter: /^assigned$/, state: /^open$/, per_page: PER, page: NUM }, null],
      // AS-GH (Assistant wave 6, AH-5 / AH-PNoxpress-1 / AH-PWaymark-3):
      // the Assistant reads releases, files on a branch, Actions runs,
      // pull requests and commits. GET only; nothing here writes.
      ["GET", GH_REPO("releases"), { per_page: PER, page: NUM }, null],
      ["GET", GH_REPO("releases\\/latest"), null, null],
      ["GET", GH_CONTENTS, { ref: GH_REF }, null],
      ["GET", GH_REPO("actions\\/runs"), { per_page: PER, page: NUM, branch: GH_REF, status: /^(completed|in_progress|queued|success|failure)$/ }, null],
      ["GET", GH_REPO("pulls"), { state: /^(open|closed|all)$/, per_page: PER, page: NUM }, null],
      ["GET", GH_REPO("commits"), { per_page: PER, sha: GH_REF }, null]
    ]
  },
  // Wave 6C, read-only: Raindrop.io collections and bookmarks → Bookmarks
  raindrop: {
    root: "/rest/v1",
    host: "api.raindrop.io",
    keys: { key: /^[A-Za-z0-9-]{30,80}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/collections$/, {}, null],
      ["GET", /^\/collections\/childrens$/, {}, null],
      ["GET", /^\/raindrops\/0$/, { perpage: PER50, page: NUM }, null]
    ]
  },
  // Waves 6D/6E, read-only: Notion pages → Notes, databases → Spreadsheet
  // (search and a database query are POSTs that read)
  notion: {
    root: "/v1",
    host: "api.notion.com",
    keys: { key: /^(secret_|ntn_)[A-Za-z0-9]{30,80}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    extra: { "Notion-Version": "2022-06-28" },
    allow: [
      ["POST", /^\/search$/, null, { filter: "=nt_flt|nt_dbf", page_size: "nlim", start_cursor: "ncur" }, "ntq"],
      ["GET", /^\/blocks\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/children$/, { page_size: PER, start_cursor: NT_ID }, null],
      // a database's rows (wave 6E): a POST that reads, no filter or sort
      ["POST", /^\/databases\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/query$/, null, { page_size: "nlim", start_cursor: "ncur" }, null]
    ]
  },
  // Time trackers (Timesheet T5), read-only: time entries into Timesheet
  toggl: {
    root: "/api/v9",
    host: "api.track.toggl.com",
    keys: { key: /^[a-f0-9]{32}$/ },
    auth: (b) => ["Authorization", "Basic " + btoa(b.key + ":api_token")],
    allow: [
      ["GET", /^\/me$/, null, null],
      ["GET", /^\/me\/(projects|clients)$/, null, null],
      ["GET", /^\/me\/time_entries$/, { start_date: DAY, end_date: DAY }, null]
    ]
  },
  clockify: {
    root: "/api/v1",
    host: "api.clockify.me",
    keys: { key: /^[A-Za-z0-9+\/=_-]{30,100}$/ },
    auth: (b) => ["X-Api-Key", b.key],
    allow: [
      ["GET", /^\/user$/, null, null],
      ["GET", new RegExp("^\\/workspaces\\/" + TT_HEX24 + "\\/user\\/" + TT_HEX24 + "\\/time-entries$"),
        { start: TT_ISOZ, end: TT_ISOZ, page: NUM, "page-size": LIM1000, hydrated: TT_TRUE }, null]
    ]
  },
  harvest: {
    root: "/v2",
    host: "api.harvestapp.com",
    keys: { key: /^[0-9]{3,12}\.pt\.[A-Za-z0-9_-]{30,200}$/, token: /^[0-9]{3,12}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    extraOf: (b) => ({ "Harvest-Account-Id": b.token }),
    allow: [
      ["GET", /^\/users\/me$/, null, null],
      ["GET", /^\/time_entries$/, { from: DAY, to: DAY, page: NUM, per_page: TT_PER2000 }, null]
    ]
  },
  // AIQ-1 (AI usage): Cloudflare Workers AI, the same row as links/core.js
  cfai: {
    root: "/client/v4",
    host: "api.cloudflare.com",
    keys: { key: /^[A-Za-z0-9_-]{30,80}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    reads: true,
    allow: [
      ["GET", /^\/user\/tokens\/verify$/, null, null],
      ["POST", /^\/graphql$/, null, { query: "cfq", variables: "cfvars" }, "cfq"]
    ]
  },
  // AS-BF (Assistant wave 6b, AH-4b): Buffer, the same row as links/core.js
  buffer: {
    root: "",
    host: "api.buffer.com",
    keys: { key: /^[A-Za-z0-9._-]{20,400}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["POST", /^\/$/, null, { query: "bfquery" }, "bfq"]
    ]
  },
  // AS-PF (Assistant wave 6, AH-5): Printful, read only, the same rows as links/core.js
  printful: {
    root: "",
    host: "api.printful.com",
    keys: { key: /^[A-Za-z0-9]{30,100}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/stores$/, null, null],
      ["GET", /^\/sync\/products$/, { offset: NUM, limit: PER, status: PF_SYNC, search: PF_SEARCH }, null],
      ["GET", /^\/sync\/products\/[0-9]{1,12}$/, null, null],
      ["GET", /^\/orders$/, { offset: NUM, limit: PER, status: PF_ORDER }, null],
      ["GET", /^\/orders\/[0-9]{1,12}$/, null, null],
      ["GET", /^\/products$/, { category_id: NUM }, null],
      ["GET", /^\/products\/[0-9]{1,9}$/, null, null]
    ]
  },
  // Kimai 2: the person's own install (or kimai.cloud), host checked like WooCommerce's
  kimai: {
    root: "/api",
    keys: { key: /^[A-Za-z0-9_-]{16,128}$/ },
    auth: (b) => ["Authorization", "Bearer " + b.key],
    allow: [
      ["GET", /^\/version$/, null, null],
      ["GET", /^\/timesheets$/, { begin: TT_LDT, end: TT_LDT, size: LIM500, page: NUM, full: TT_TRUE }, null]
    ]
  }
};

const BASE_RE = /^(\/[a-z0-9._~-]{1,60}){0,3}$/i;

// Production Ledger 1.3+ write values (wave P16), the same as links/core.js
const PL_KEY = /^[a-z0-9_]{1,40}$/, PL_NET = /^[0-9]{1,6}(\.[0-9]{1,4})?$/, PL_VAT = /^([0-9]{1,2}(\.[0-9]{1,2})?|100(\.00?)?)$/,
  PL_PRICE = /^[0-9]{1,7}(\.[0-9]{1,2})?$/;
const plText = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);
const plPid = (v) => Number.isInteger(v) && v > 0 && v < 1e12;
function okPlLine(l) {
  if (!l || typeof l !== "object" || Array.isArray(l) || !("product_id" in l) || !("qty" in l)) return false;
  return Object.keys(l).every((k) => {
    if (k === "product_id") return plPid(l[k]);
    if (k === "qty") return Number.isInteger(l[k]) && l[k] >= 1 && l[k] <= 999;
    if (k === "price") return typeof l[k] === "string" && PL_PRICE.test(l[k]);
    return false;
  });
}
function okPlVal(kind, v) {
  if (kind === "plkey") return typeof v === "string" && PL_KEY.test(v);
  if (kind === "plday") return typeof v === "string" && DAY.test(v);
  if (kind === "plnet") return typeof v === "string" && PL_NET.test(v);
  if (kind === "plvat") return typeof v === "string" && PL_VAT.test(v);
  if (kind === "plpid") return plPid(v);
  if (kind === "plpay") return v === "cash" || v === "card";
  if (kind === "pllines") return listOf(v, 1, 50, okPlLine);
  const m = /^pl([0-9]{2,3})$/.exec(kind);
  return !!m && plText(v, +m[1]);
}

function okVal(kind, v) {
  if (kind === "int") return Number.isInteger(v) && v >= -1000000000 && v <= 1000000000;
  if (kind === "bool") return v === true || v === false;
  if (kind === "status") return ORDER_ST.indexOf(v) >= 0;
  if (kind === "text") return typeof v === "string" && v.length > 0 && v.length <= 1000;
  if (kind === "draft") return v === "draft";
  if (kind === "ptype") return v === "simple";
  if (kind === "sku") return typeof v === "string" && SKU.test(v);
  if (kind === "money") return typeof v === "string" && /^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(v);
  if (kind === "dec") return typeof v === "string" && /^[0-9]{1,6}(\.[0-9]{1,3})?$/.test(v);
  if (kind === "dec0" || kind === "money0") return v === "" || okVal(kind.slice(0, -1), v);
  if (kind === "stst") return v === "instock" || v === "outofstock" || v === "onbackorder";
  if (kind === "desc") return typeof v === "string" && v.length <= 8000;
  if (kind === "ptitle") return typeof v === "string" && v.trim().length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f<>]/.test(v);
  if (kind === "phtml") return okPHtml(v);
  if (kind === "pstatus") return v === "draft" || v === "pending" || v === "private" || v === "publish";
  if (kind === "pterms") return Array.isArray(v) && v.length >= 1 && v.length <= 10 && v.every((t) => !!t && typeof t === "object" && !Array.isArray(t) &&
    Object.keys(t).length === 1 && Number.isInteger(t.id) && t.id >= 1 && t.id <= 1e12);
  if (kind === "cpns") return listOf(v, 1, 100, okCoupon);
  if (kind === "rsv") return v === 1;
  if (kind === "rsday") return typeof v === "string" && RS_DAY.test(v);
  if (kind === "rsctrs") return listOf(v, 0, RS_MAX, okRsCtr);
  if (kind === "rsrqst") return v === "oros" || v === "closed";
  if (kind === "rspfst") return v === "oros" || v === "done" || v === "declined";
  if (kind === "rsreply") return rsText(v, 500);
  if (kind === "rsdtst") return v === "oros" || v === "applied" || v === "declined";
  if (kind === "rsdtitems") return listOf(v, 1, RS_DT_MAX, okRsDtItem);
  if (kind === "rsworks") return listOf(v, 0, RS_WORKS, okRsWork);
  if (kind === "rspv") return v === 1 || v === 2;
  if (kind === "rsflows") return listOf(v, 0, RS_FLOWS, okRsFlow);
  if (kind === "dims") return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 &&
    Object.keys(v).every((k) => (k === "length" || k === "width" || k === "height") && okVal("dec", v[k]));
  if (kind === "dims0") return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 &&
    Object.keys(v).every((k) => (k === "length" || k === "width" || k === "height") && okVal("dec0", v[k]));
  if (kind === "tolinv") return okInvoice(v);
  if (kind === "mlbatch") return listOf(v, 1, 50, okMlItem);
  if (kind === "mlcname") return mlText(v, 255);
  if (kind === "bfquery") return okBfQuery(v);   // AS-BF
  if (kind === "cfq") return v === CF_Q;            // AIQ-1
  if (kind === "cfvars") return okCfVars(v);
  if (kind === "mlctype") return v === "regular";
  if (kind === "mlcemails") return listOf(v, 1, 1, okMlEmail);
  if (kind === "mlcgroups") return listOf(v, 1, 20, (g) => typeof g === "string" && /^[0-9]{1,20}$/.test(g));
  if (kind === "mcmembers") return listOf(v, 1, 250, okMcMember);
  if (kind === "bvrows") return listOf(v, 1, 250, okBvRow);
  if (kind === "bvlist") return listOf(v, 1, 1, (n) => Number.isInteger(n) && n > 0 && n < 1e12);
  if (kind === "emails") return listOf(v, 1, 150, okEmail);
  if (kind === "olim") return Number.isInteger(v) && v >= 1 && v <= 200;
  if (kind === "ooff") return Number.isInteger(v) && v >= 0 && v <= 10000000;
  if (kind === "nlim") return Number.isInteger(v) && v >= 1 && v <= 100;
  if (kind === "ncur") return typeof v === "string" && NT_ID.test(v);
  if (kind.slice(0, 2) === "pl") return okPlVal(kind, v);
  if (kind.slice(0, 2) === "eb") return okEbVal(kind, v);
  // "=a" or "=a|b": exactly one of the fixed values
  if (kind[0] === "=") return kind.slice(1).split("|").some((k) => Object.prototype.hasOwnProperty.call(ODOO_J, k) && JSON.stringify(v) === ODOO_J[k]);
  return false;
}

// A WooCommerce product picture (Newsletter wave E4, same rule as
// links/core.js checkImg): { m: "GET", path: "/wp-content/uploads/…", img: 1 }
// from the shop's own address, fetched without the keys; the answer is
// the picture itself (base64), only JPEG, PNG, GIF or WebP.
const IMG_PATH = /^\/wp-content\/uploads(\/([A-Za-z0-9_~-]|%[89A-Fa-f][0-9A-Fa-f])([A-Za-z0-9._~-]|%[89A-Fa-f][0-9A-Fa-f]){0,150}){1,6}\.(jpe?g|png|gif|webp)$/i;
const IMG_TYPE = /^image\/(jpeg|png|gif|webp)\s*(;|$)/i;
function checkImg(p, r) {
  if (p !== "woo" || r.img !== 1 || r.m !== "GET" || r.body !== undefined) return "path";
  if (typeof r.path !== "string" || r.path.length > 400 || !IMG_PATH.test(r.path) || /\.\./.test(r.path)) return "path";
  return "";
}

// "" when the request may go, else the reason. body is an object here
// (checkReq in links/core.js takes the same shape).
export function checkExtReq(p, r) {
  const pl = PLATFORMS[p];
  if (!pl || !Object.prototype.hasOwnProperty.call(PLATFORMS, p)) return "p";
  if (!r || typeof r !== "object") return "req";
  if (r.img !== undefined) return checkImg(p, r);
  if (r.m !== "GET" && r.m !== "PUT" && r.m !== "POST") return "method";
  if (typeof r.path !== "string" || r.path.length > 400 || r.path[0] !== "/") return "path";
  if (/[#\\\s@]|%(?!2B|2F|3D)/.test(r.path) || r.path.indexOf("//") >= 0 || /(^|\/)\.\.?(\/|$|\?)/.test(r.path)) return "path";
  const qi = r.path.indexOf("?");
  const path = qi < 0 ? r.path : r.path.slice(0, qi), query = qi < 0 ? "" : r.path.slice(qi + 1);
  const rule = pl.allow.find((a) => a[0] === r.m && a[1].test(path));
  if (!rule) return "path";
  const seen = {};
  if (query) {
    if (!rule[2]) return "query";
    for (const kv of query.split("&")) {
      const i = kv.indexOf("=");
      const k = i < 0 ? kv : kv.slice(0, i), v = i < 0 ? "" : kv.slice(i + 1);
      if (!Object.prototype.hasOwnProperty.call(rule[2], k) || Object.prototype.hasOwnProperty.call(seen, k) || !rule[2][k].test(v)) return "query";
      seen[k] = v;
    }
  }
  // a check across the query's values (PayPal: a date range ≤ 31 days)
  if (rule[5] && !rule[5](seen)) return "query";
  if (r.m === "GET") return r.body === undefined ? "" : "body";
  const b = r.body;
  if (!b || typeof b !== "object" || Array.isArray(b)) return "body";
  const keys = Object.keys(b);
  if (!keys.length) return "body";
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(rule[3], k) || !okVal(rule[3][k], b[k])) return "body";
  }
  if (rule[4] && !WHOLE[rule[4]](b)) return "body";
  return "";
}

export function validExt(b) {
  const pl = PLATFORMS[b.p];
  if (!pl || !Object.prototype.hasOwnProperty.call(PLATFORMS, b.p)) return "p";
  if (pl.env) {
    // fixed hosts: only the environment is chosen
    if (typeof b.env !== "string" || !Object.prototype.hasOwnProperty.call(pl.env, b.env)) return "host";
    if (b.host !== undefined || b.base !== undefined) return "host";
  } else if (pl.host || pl.hostOf) {
    // fixed hosts (or the key's data centre): never one from the caller
    if (b.host !== undefined || b.base !== undefined || b.env !== undefined) return "host";
  } else {
    if (!validHost(b.host)) return "host";
    if (typeof b.base !== "string" || !BASE_RE.test(b.base) || /(^|\/)\.\.?(\/|$)/.test(b.base)) return "base";
  }
  // a database name only where the platform has one (Odoo)
  if (b.db !== undefined && !(pl.db && typeof b.db === "string" && DB_RE.test(b.db))) return "db";
  if (!Array.isArray(b.reqs) || !b.reqs.length || b.reqs.length > lim(b.p, "reqs")) return "reqs";
  // RS-CTR: a call of the contracts routes is only those, with only the contracts key
  const rsN = b.reqs.filter(r => r && rsRoute(b.p, r.path)).length;
  if (rsN && rsN !== b.reqs.length) return "reqs";
  if (rsN) {
    if (typeof b.rsk !== "string" || !RS_KEY.test(b.rsk) || b.ck !== undefined || b.cs !== undefined) return "key";
  } else {
    if (b.rsk !== undefined) return "key";
    for (const k of Object.keys(pl.keys)) if (typeof b[k] !== "string" || !pl.keys[k].test(b[k])) return "key";
  }
  // a write that must happen once (an invoice) travels alone in its call
  if (pl.once && b.reqs.length > 1 && b.reqs.some(r => r && r.m !== "GET")) return "reqs";
  // a product picture travels alone in its call (CPU: base64 runs on the relay)
  if (b.reqs.length > 1 && b.reqs.some(r => r && r.img !== undefined)) return "reqs";
  // so does a creator's photo (RS-PF W2)
  if (b.reqs.length > 1 && b.reqs.some(r => r && rsPhoto(b.p, r.path))) return "reqs";
  for (const r of b.reqs) {
    if (r && r.body !== undefined) {
      if (typeof r.body !== "string" || r.body.length > bodyCap(b.p, b.reqs)) return "body";
      let o;
      try { o = JSON.parse(r.body); } catch (e) { return "body"; }
      const bad = checkExtReq(b.p, { m: r.m, path: r.path, body: o });
      if (bad) return bad;
    } else {
      const bad = checkExtReq(b.p, r);
      if (bad) return bad;
    }
  }
  return "";
}

// The address, re-checked after URL parsing (catches any normalisation).
// img: a picture's path is from the site's address, not the API root.
function target(b, path, img) {
  const pl = PLATFORMS[b.p];
  const fixed = !!(pl.env || pl.host || pl.hostOf);
  const host = pl.env ? pl.env[b.env] : pl.host ? pl.host : pl.hostOf ? pl.hostOf(b) : b.host.toLowerCase();
  if (!host) return null;
  const rs = rsRoute(b.p, path);
  if (rs) path = path.slice(3);                  // "/rs/contracts" → rs/v1 "/contracts"
  const baseHref = "https://" + host + (fixed ? "" : b.base) + (img ? "" : rs ? "/wp-json/rs/v1" : pl.root);
  const u = new URL(baseHref + path);
  if (u.protocol !== "https:" || u.port !== "" || u.username || u.password) return null;
  if (u.hostname !== host || u.href !== baseHref + path) return null;
  return u.href;
}

async function readBytes(res, max) {
  const reader = res.body ? res.body.getReader() : null;
  if (!reader) return new Uint8Array(0);
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { try { await reader.cancel(); } catch (e) {} return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return all;
}
function b64(bytes) {
  if (typeof bytes.toBase64 === "function") return bytes.toBase64();
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
// A creator's photo (RS-PF W2): the contracts key, no redirect; only a
// 2xx with a JPEG, PNG or WebP by its first bytes comes back, as base64
// with the type read from those bytes. Nothing else from the shop.
async function onePhoto(url, headers, fetchFn, signal, room) {
  const res = await fetchFn(url, { method: "GET", headers, redirect: "manual", signal });
  if (res.status < 200 || res.status > 299) { try { if (res.body) await res.body.cancel(); } catch (e) {} return { status: res.status }; }
  const bytes = room > 0 ? await readBytes(res, room) : null;
  if (!bytes) { try { if (res.body) await res.body.cancel(); } catch (e) {} return { status: res.status, err: "photo-big" }; }
  const type = photoType(bytes);
  if (!type) return { status: res.status, err: "photo-type" };
  return { status: res.status, type, b64: b64(bytes), n: bytes.length };
}
// One product picture: no keys, no cookies, only an image back.
async function oneImg(url, fetchFn, signal, room) {
  const res = await fetchFn(url, { method: "GET", headers: { Accept: "image/webp,image/png,image/jpeg,image/gif", "User-Agent": "orOS-Connect/1.0 (+https://useoros.online)" },
                                   redirect: "manual", signal });
  if (res.status < 200 || res.status > 299) { try { if (res.body) await res.body.cancel(); } catch (e) {} return { status: res.status }; }
  const type = (res.headers.get("Content-Type") || "").trim();
  if (!IMG_TYPE.test(type)) { try { if (res.body) await res.body.cancel(); } catch (e) {} return { status: res.status, err: "type" }; }
  const bytes = room > 0 ? await readBytes(res, room) : null;
  if (!bytes) { try { if (res.body) await res.body.cancel(); } catch (e) {} return { status: res.status, err: "too-big" }; }
  return { status: res.status, type: type.split(";")[0].toLowerCase(), b64: b64(bytes), n: bytes.length };
}

async function readCapped(res, max) {
  const reader = res.body ? res.body.getReader() : null;
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { try { await reader.cancel(); } catch (e) {} return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return new TextDecoder().decode(all);
}

// fetchFn(url, init) → Response; now() → ms (tests drive both).
export async function runExt(b, fetchFn, now) {
  now = now || (() => Date.now());
  const pl = PLATFORMS[b.p];
  const start = now();
  let auth;
  if (pl.tokenOf) {
    // a token for this call only (PayPal): no token, no request
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), lim(b.p, "timeout"));
    let tk;
    try { tk = await pl.tokenOf(b, fetchFn, ctl.signal); }
    catch (e) { tk = { err: ctl.signal.aborted ? "timeout" : "network" }; }
    finally { clearTimeout(timer); }
    if (!tk.auth) return { res: b.reqs.map(() => (tk.status ? { status: tk.status, err: tk.err || "network" } : { err: tk.err || "network" })) };
    auth = tk.auth;
  } else auth = pl.auth(b);
  const out = new Array(b.reqs.length);
  let outBytes = 0, next = 0;
  async function one(i) {
    const r = b.reqs[i];
    const left = lim(b.p, "budget") - (now() - start);
    // never sent: a code of its own, so a caller knows a write did not happen
    if (left <= 0) { out[i] = { err: "skipped" }; return; }
    const url = target(b, r.path, r.img === 1);
    if (!url) { out[i] = { err: "network" }; return; }
    if (r.img === 1) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), Math.min(lim(b.p, "timeout"), left));
      const room = Math.max(0, Math.min(EXT_LIMITS.imgOut, Math.floor((EXT_LIMITS.totalOut - outBytes) * 3 / 4)));
      outBytes += room;
      try {
        const x = await oneImg(url, fetchFn, ctl.signal, room);
        outBytes -= room;
        outBytes += x.b64 ? x.b64.length : 0;
        delete x.n;
        out[i] = x;
      } catch (e) {
        outBytes -= room;
        out[i] = { err: ctl.signal.aborted ? "timeout" : "network" };
      } finally {
        clearTimeout(timer);
      }
      return;
    }
    const headers = { Accept: "application/json", "User-Agent": "orOS-Connect/1.0 (+https://useoros.online)" };
    headers[auth[0]] = auth[1];
    const extra = pl.extraOf ? pl.extraOf(b) : pl.extra;
    if (extra) Object.keys(extra).forEach((k) => { headers[k] = extra[k]; });
    if (rsPhoto(b.p, r.path)) {
      headers.Accept = "image/webp,image/png,image/jpeg";
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), Math.min(lim(b.p, "timeout"), left));
      const room = Math.max(0, Math.min(EXT_LIMITS.imgOut, Math.floor((EXT_LIMITS.totalOut - outBytes) * 3 / 4)));
      outBytes += room;
      try {
        const x = await onePhoto(url, headers, fetchFn, ctl.signal, room);
        outBytes -= room;
        outBytes += x.b64 ? x.b64.length : 0;
        delete x.n;
        out[i] = x;
      } catch (e) {
        outBytes -= room;
        out[i] = { err: ctl.signal.aborted ? "timeout" : "network" };
      } finally {
        clearTimeout(timer);
      }
      return;
    }
    let body;
    if (r.body !== undefined) { headers["Content-Type"] = "application/json"; body = r.body; }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.min(lim(b.p, "timeout"), left));
    try {
      const res = await fetchFn(url, { method: r.m, headers, body, redirect: "manual", signal: ctl.signal });
      const room = Math.max(0, Math.min(lim(b.p, "bodyOut"), EXT_LIMITS.totalOut - outBytes));
      outBytes += room;
      const text = room > 0 ? await readCapped(res, room) : null;
      outBytes -= room;
      if (text === null) { try { if (res.body) await res.body.cancel(); } catch (e) {} out[i] = { status: res.status, err: "too-big" }; return; }
      outBytes += text.length;
      out[i] = { status: res.status, body: text };
    } catch (e) {
      out[i] = { err: ctl.signal.aborted ? "timeout" : "network" };     // never e.message: it may carry the URL
    } finally {
      clearTimeout(timer);
    }
  }
  // writes run one after another, in order; reads may overlap
  const writes = !pl.reads && b.reqs.some((r) => r.m !== "GET");
  async function worker() {
    while (next < b.reqs.length) {
      const i = next++;
      await one(i);
    }
  }
  const n = writes ? 1 : Math.min(EXT_LIMITS.concurrency, b.reqs.length);
  const ws = [];
  for (let w = 0; w < n; w++) ws.push(worker());
  await Promise.all(ws);
  return { res: out };
}
