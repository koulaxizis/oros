# orOS mail relay

A web page cannot speak IMAP or SMTP, so the Mail app talks to this
small Cloudflare Worker over HTTPS, and the Worker talks IMAP to the
mail server. It is stateless: each request opens one IMAP session,
runs one operation, logs out and forgets everything. Nothing is stored
and nothing is logged.

```
Mail app (browser) ──HTTPS/JSON──▶ relay (Worker) ──IMAP over TLS──▶ mail server
```

## Files

| File | What it does |
|---|---|
| `worker.js` | Entry point: wires Cloudflare's `connect()` (TCP + TLS) into `core.js` |
| `core.js` | HTTP side: CORS (allowed origins only), request validation, rate limit, the operations |
| `web.js` | The Reader's `web` operation: fetches public feeds and pages (see below) |
| `canva.js` | The Atelier's `canva` operation: Canva Connect sign-in and PowerPoint export (see below) |
| `imap.js` | Minimal IMAP4rev1 client (login, LIST, STATUS, EXAMINE/SELECT, UID SEARCH/FETCH/STORE/MOVE/COPY/EXPUNGE, CREATE, APPEND) |
| `smtp.js` | Minimal SMTP submission client (465 TLS / 587 STARTTLS, AUTH PLAIN or LOGIN) |
| `sieve.js` | Minimal ManageSieve client (RFC 5804; port 4190, STARTTLS required, SASL PLAIN) |
| `papi.js` | Newsletter's provider HTTP APIs (Brevo, Postmark, SendGrid, Mailgun): fixed hosts, an exact allowlist (see below) |
| `ext.js` | Connected services' `ext` operation: a person's own shop (WooCommerce) when the browser can't reach it, timologisi.online (myDATA), the email platforms (MailerLite, Mailchimp, Brevo) the CRMs (HubSpot, Pipedrive, Odoo), Stripe, Invoice Ninja, Todoist, Trello, GitHub, Raindrop.io, Notion, Enable Banking and PayPal, all read-only; exact allowlist (see below) |
| `newsletter.js` | Newsletter's public sign-up form and one-click unsubscribe, kept in D1 until the list's orOS pulls them (see below) |
| `crmform.js` | CRM's public contact form (`/crm/f/<k>`) and op `crmf`, kept in the same D1 until the user's CRM picks the messages up (see below) |
| `forms.js` | Forms' public forms (`/fm/<k>`) and op `frm`: encrypted form definitions and sealed answers in the same D1 until the owner's device picks them up (see below) |
| `share.js` | "Send to someone" links with an expiry: op `shr` and `/s/<id>/<i>`, encrypted pieces kept in their own D1 until they expire or are revoked (see below) |
| `oasa.js` | Maps' `oasa` operation: live bus arrivals at Athens stops from OASA Telematics, which sends no CORS headers; fixed host, exact `act` allowlist, digit-only stop codes, 64 KB / 8 s, JSON only, 15 s shared cache (see below) |
| `pm.js` | Maps' offline packs (`/pm/<YYYYMMDD>.pmtiles`): one byte range of the newest Protomaps daily build, which sends no CORS headers; fixed host, 8-digit date, one closed range up to 16 MB, streamed, orOS's origins only (see below) |
| `remote.js` | Studio Remote's meeting rooms: a Durable Object that joins two WebSockets (see below) |
| `push.js` | Notifications with orOS closed (op `push`): one Durable Object per device holding its encrypted reminders, sent by Web Push at their time (see below) |
| `house.js` | Households (`/h/<box>`): one Durable Object per household holding only encrypted shared documents, invites, join requests and key envelopes, with live notices over a WebSocket (see below) |
| `hook.js` | Automations' incoming webhooks (`/wh/<id>.<sec>`, op `hook`): one Durable Object per device holding what arrived, encrypted to that device's key, until it pulls and acks it (see below) |
| `gate.js` | orOS Gate: Claude (a claude.ai custom connector) reads a person's orOS through their own open device: MCP over Streamable HTTP at `/mcp`, OAuth 2.1 + PKCE, one Durable Object per gate that passes calls to the device's WebSocket and stores nothing of the answers (see below) |
| `dav.js` | Sync through WebDAV: `/dav` passes one WebDAV request to the user's own server when that server sends no CORS headers (see below) |
| `wrangler.toml` | Worker name and `ALLOWED_ORIGINS` |

Tests: `tests/mail.test.js` (Node, runs in CI) drives `core.js` +
`imap.js` against a scripted IMAP server.

## Operations

`POST /v1` with JSON `{ op, acct: { host, port, sec, user, pass }, … }`.
Answer: `{ ok: true, data }` or `{ ok: false, error: { code, msg } }`.

| op | Extra fields | Returns |
|---|---|---|
| `check` | | number of folders (login test) |
| `folders` | | `[{ name, delim, flags, total, unseen }]` |
| `list` | `folder`, `limit` (≤200), `beforeUid?`, `known?` (UID set) | `{ uidvalidity, exists, uids, msgs[{ uid, flags, date, size, hdr(base64) }], flags{uid: [...]}, more }` |
| `fetch` | `folder`, `uid` | `{ uid, uidvalidity, size, raw(base64) }` (≤20 MB) |
| `flag` | `folder`, `uids[]`, `add[]`, `remove[]` | `{ uidvalidity }` |
| `move` | `folder`, `uids[]` (1–500), `to` (≠ `folder`) | `{ uidvalidity }` (UID MOVE; else UID COPY + \\Deleted + UID EXPUNGE, or EXPUNGE without UIDPLUS) |
| `expunge` | `folder`, `uids[]` (1–500) | `{ uidvalidity }` (deletes for good) |
| `create` | `folder` | `{ ok }` (an existing folder is fine; also subscribes it) |
| `rename` | `folder` (not INBOX), `to` | `{ ok }` (subfolders follow; subscription moves) |
| `delete` | `folder` (not INBOX) | `{ ok }` (with its messages; servers refuse one with subfolders → `no`) |
| `search` | `folder`, `q` (≤200 chars, ≤6 words), `where?` (`text`\|`from`\|`subject`), `limit?` (≤100) | `{ uidvalidity, uids, total, msgs[...] }` (as `list`; `uids` = last 2000 hits) |
| `draft` | `folder`, `raw` (base64, ≤10 MB), `replace?` (UID), `mid?` (its Message-ID) | `{ uid, uidvalidity, replaced }` (APPEND with \\Draft \\Seen, then erases `replace`; `uid` 0 when the server tells neither APPENDUID nor finds `mid`) |
| `smtpcheck` | `smtp:{ host, port (465\|587), sec, user, pass }` | `{ ok }` (SMTP login test) |
| `send` | `smtp`, `from`, `rcpt[]` (1–50), `raw` (base64 RFC 5322 message, ≤10 MB), `sent?` (folder) | `{ sent, appended, appendErr }` |
| `sieve` | `act` (`check`\|`put`\|`off`), `host?` (ManageSieve host, default the IMAP host; port 4190), `script` (put, ≤32 KB), `prev?` (off) | check: `{ impl, ext[], scripts[{ name, active }], active, ours }`; put: `{ prev }`; off: `{ active }` |

`send` hands the message, built by the browser (`mail/compose.js`), to
the SMTP server, then files a copy in `sent` with IMAP APPEND. Filing
is best effort: a failure there is reported in `appendErr`, never as
"not sent". Its request (and a `draft`'s) may be up to 14 MB, attachments included; every other op stays at 64 KB.

`sieve` keeps the account's rules and out-of-office reply on the mail
server (built by `mail/sieve.js`). Mail owns one script, `orOS`: `put`
uploads and activates it and returns the script that was active before;
`off` re-activates that one (`prev`) only while ours or nothing is
active. The password is sent only after STARTTLS. Gmail, Outlook and
Yahoo have no ManageSieve: `check` then fails with `connect`/`timeout`.

Error codes: `origin`, `rate`, `bad-request`, `connect`, `tls`,
`auth`, `timeout`, `closed`, `proto`, `no`, `gone`, `too-big`, `rcpt` (a recipient refused), `script` (the server refused a Sieve script).

## The `web` operation (Reader app)

Most sites send no CORS headers, so a page cannot read their feeds.
The Reader asks the site directly first and uses this operation only
when that fails.

`POST /v1` with `{ op: "web", reqs: [{ url, etag?, lm? }] }` (up to 10).
Answer: `{ ok: true, data: { res: [...] } }`, one entry per request, in
order: `{ status, url (after redirects), type, etag, lm, retry, body
(base64) }`, or `{ err }` with `url`, `host`, `port`, `type`,
`too-big`, `timeout`, `redirect`, `network` or `budget`. A 304 (not
modified, thanks to `etag` / `lm`) has no body.

- GET only, `http`/`https` only, ports 80, 443, 8080 or 8443 only.
- Public host names only (the same check as for mail servers); every
  redirect hop is checked again, at most 5 hops.
- No cookies, no credentials. Pictures, audio, video and fonts are
  refused (`type`): feeds and pages only.
- 5 MB per response, 12 MB per call, 15 s per request, 45 sub-requests
  per call (Cloudflare's free plan allows 50).

Note: within those checks the `web` op is a generic GET proxy for
public pages, limited like every call to 60 requests per minute per
client IP. It runs on the same Worker as Mail, so both share the
owner's free Workers quota.

Tests: `tests/feeds.test.js` drives `core.js` + `web.js` with a fake
`fetch`.

## The `canva` operation (Atelier app)

Atelier can bring designs over from a Canva account through the
Canva Connect API. Canva only lets a server exchange sign-in codes
(it needs the integration's client secret and sends no CORS
headers), so the relay keeps that secret and passes the user's own
calls through. The user's Canva tokens stay on their device and come
with each call; the relay stores and logs nothing.

`POST /v1` with `{ op: "canva", act, … }`:

| act | Extra fields | Returns |
|---|---|---|
| `config` | | `{ configured, clientId }` |
| `token` | `code`, `verifier` (PKCE), `redirect` (a page of an allowed origin) | `{ access, refresh, expires, scope }` |
| `refresh` | `refresh` | same (Canva refresh tokens work once) |
| `designs` | `token`, `cont?`, `query?` | `{ items[{ id, title, thumb, tw, th, pages, updated, types }], cont }` |
| `export` | `token`, `id`, `kind?` (`"pptx"` default, or `"pdf"`) | `{ job, status, urls, err }` (PowerPoint export, or Canva's PDF of the design for its effects) |
| `job` | `token`, `job` | same |
| `file` | `url` (https, `*.canva.com` only, every redirect hop checked) | the file's bytes, `application/octet-stream`, ≤60 MB |

Error codes: `canva-off` (no secrets set), `auth` (sign in to Canva
again), `rate`, `canva` (Canva's own message), `too-big`, `url` (a download redirected off Canva), `network`.

Tests: `tests/canva-relay.test.js` drives `core.js` + `canva.js` with a
mocked Canva API.

### Turning it on (once)

1. Canva account with two-step verification (MFA) on.
2. <https://www.canva.com/developers/integrations/connect-api> →
   **Create an integration** (public), any name, e.g. "orOS Atelier".
3. **Scopes:** `design:meta:read` and `design:content:read`.
4. **Authentication › Authorized redirects:**
   `https://useoros.online/atelier/canva-callback.html`
5. **Credentials:** copy the Client ID, click **Generate secret**, copy it.
6. Cloudflare → Workers & Pages → `oros-mail-relay` → Settings →
   Variables and secrets → add two **secrets**: `CANVA_CLIENT_ID` and
   `CANVA_CLIENT_SECRET`. Deploy.

An integration Canva has not reviewed is meant for development by its
owner; whether Canva lets the owner's own account use it day to day
without review was not verified (Canva's docs do not say). Other
people's accounts need the review. Private integrations need a Canva
Enterprise plan.

## The `papi` operation (Newsletter: provider HTTP APIs)

Brevo, Postmark, SendGrid and Mailgun don't answer browsers, so the
relay forwards a few exact requests for Newsletter.

`POST /v1 { op: "papi", prov, key, dom?, reqs: [{ m, path, body? | type: "multipart/form-data", to, mime }] }` (≤ 40)
→ `{ res: [{ status, body } | { status, err: "too-big" } | { err: "timeout" | "network" }] }`

| prov | Base (fixed) | Auth | Allowed |
|---|---|---|---|
| `brevo` | `https://api.brevo.com/v3` | `api-key` | `POST /smtp/email`, `GET /account`, `GET /smtp/statistics/events?event,limit,offset,startDate,endDate,sort` |
| `postmark` | `https://api.postmarkapp.com` | `X-Postmark-Server-Token` | `POST /email`, `POST /email/batch`, `GET /server`, `GET /bounces?count,offset,fromdate,todate,type` |
| `sendgrid` | `https://api.sendgrid.com/v3` | `Bearer` | `POST /mail/send`, `GET /user/profile`, `GET /suppression/(bounces\|spam_reports\|unsubscribes)?start_time,end_time,limit,offset` |
| `mailgun`, `mailgun-eu` | `https://api.mailgun.net/v3`, `https://api.eu.mailgun.net/v3` | Basic `api:<key>` | `POST /<dom>/messages.mime` (multipart: `to`, the MIME message), `GET /domains/<dom>`, `GET /<dom>/(bounces\|complaints\|unsubscribes)?limit` |

Rules:
- Paths must match exactly, and every query value has its own pattern. `%`, `#`, `\`, `@`, `//` and `.`/`..` segments are refused before matching, and the built URL is checked again against the base.
- Only the relay's own headers are sent (auth, `Accept`, `Content-Type` for JSON). JSON bodies pass through untouched.
- Redirects are not followed.
- Up to 2 MB per request and 4 MB per call. 6 requests at a time, 15 s each, and a 25 s budget per call: requests not done in time come back as `timeout` for the app to retry.
- Answers are capped at 256 KB per body and 2 MB per call.
- The key is used for this call only. It never appears in an answer, an error or a log (fetch errors are reported only as `network`).

## The `ext` operation (Connected services: a person's own shop)

orOS calls the shop straight from the browser first. When it can't
(no CORS, a firewall, a host that drops the Authorization header), the
app sends the same requests here. Code: `ext.js`; tests:
`tests/links.test.js` runs one case list against both the app's
`links/core.js checkReq` and `checkExtReq` here.

`POST /v1 { op: "ext", p: "woo", host, base, ck, cs, reqs: [{ m, path, body? }] }` (≤ 10)
→ `{ res: [{ status, body } | { status, err: "too-big" } | { err: "timeout" | "network" }] }`

WooCommerce: `https://<host><base>/wp-json/wc/v3<path>`, Basic auth
`ck:cs` (`ck_` / `cs_` + 40 hex, checked).

| Method | Path | Query / body |
|---|---|---|
| GET | `/system_status` | |
| GET | `/products` | `page, per_page (1-100), orderby, order, status, type, modified_after` |
| GET | `/products/<n>`, `/orders/<n>` | |
| GET | `/products/<n>/variations` | `page, per_page, orderby, order` |
| GET | `/orders` | `page, per_page, orderby, order, status, after, modified_after` |
| PUT | `/products/<n>`, `/products/<n>/variations/<m>` | `{ stock_quantity: int, manage_stock: bool }` only |
| PUT | `/orders/<n>` | `{ status }` (a WooCommerce order status) only |
| POST | `/orders/<n>/notes` | `{ note (≤1000), customer_note: bool }` only |

Rules:
- The host is the person's own, checked like a mail server: a public DNS name, https, default port. `base` is up to 3 plain path segments (a WordPress in a sub-folder).
- `%`, `#`, `\`, `@`, whitespace, `//` and `.`/`..` segments are refused; the built URL is parsed and checked again.
- Redirects are not followed. Writes run one at a time, in order; reads up to 4 at a time.
- 16 KB per request body; answers up to 2 MB each and 8 MB per call; 20 s per request, 28 s per call.
- The keys are used for this call only: never stored, logged or echoed (fetch errors come back only as `network`).

### Email platforms (`p: "mlite" | "mchimp" | "brevo"`, Newsletter)

`POST /v1 { op: "ext", p, key, reqs }`: no `host`, `base` or `env`.
MailerLite `https://connect.mailerlite.com/api<path>` (`Authorization: Bearer`),
Mailchimp `https://<dc>.api.mailchimp.com/3.0<path>` (dc = the key's suffix,
`-us21`; Basic `oros:<key>`; Mailchimp never answers browsers, so orOS
always comes here), Brevo `https://api.brevo.com/v3<path>` (`api-key`).

| Platform | Method | Path | Query / body |
|---|---|---|---|
| MailerLite | GET | `/groups` | `limit (≤1000), page` |
| MailerLite | GET | `/groups/<n>/subscribers` | `filter[status]` (active, unsubscribed, unconfirmed, bounced, junk), `limit, cursor` |
| MailerLite | POST | `/batch` | `{ requests }`: ≤ 50 × `{ method: "POST", path: "api/subscribers", body: { email, fields?: { name }, groups?: [one id], status?: "unsubscribed" } }` |
| Mailchimp | GET | `/ping`, `/lists` | `count, offset, fields` (one fixed value) |
| Mailchimp | GET | `/lists/<id>/members` | `count, offset, status, since_last_changed (…Z), fields` (one fixed value) |
| Mailchimp | POST | `/lists/<id>` | `{ members: ≤ 250 × { email_address, status: subscribed\|unsubscribed, merge_fields?: { FNAME }, language? }, update_existing }`; "subscribed" only with `update_existing: false` |
| Brevo | GET | `/account`, `/contacts/lists` | `limit (≤50), offset` |
| Brevo | GET | `/contacts/lists/<n>/contacts` | `limit (≤500), offset, modifiedSince` |
| Brevo | POST | `/contacts/import` | `{ jsonBody: ≤ 250 × { email, attributes?: { FIRSTNAME } }, listIds: [one], updateExistingContacts, emptyContactsAttributes }` |
| Brevo | POST | `/contacts/lists/<n>/contacts/remove` | `{ emails: ≤ 150 }` |

- 64 KB per request body. Nothing in these bodies can bring back a person who unsubscribed.

### CRMs (`p: "hubspot" | "pdrive"`, CRM, read-only)

`POST /v1 { op: "ext", p, key, reqs }`: no `host`, `base` or `env`.
HubSpot `https://api.hubapi.com<path>` (`Authorization: Bearer`, a private
app's token; HubSpot never answers browsers, so orOS always comes here),
Pipedrive `https://api.pipedrive.com/api/v2<path>` (`x-api-token`). Only GETs.

| Platform | Path | Query |
|---|---|---|
| HubSpot | `/crm/v3/pipelines/deals` | none |
| HubSpot | `/crm/v3/objects/companies` | `limit (≤100), after, properties` (one fixed list) |
| HubSpot | `/crm/v3/objects/contacts` | `limit, after, properties` (one fixed list), `associations=companies` |
| HubSpot | `/crm/v3/objects/deals` | `limit, after, properties` (one fixed list), `associations=companies,contacts` |
| Pipedrive | `/stages`, `/organizations`, `/persons` | `limit (≤500), cursor` |
| Pipedrive | `/deals` | `limit, cursor, status` (open, won, lost) |
| Pipedrive | `/activities` | `limit, cursor, done` (true, false) |

- A Pipedrive cursor is base64: its `+`, `/` and `=` travel as `%2B`, `%2F`,
  `%3D`. Those three are the only escapes `checkExtReq` lets through, and only
  where a query pattern allows them (the cursor); any other `%` is refused.

### Stripe (`p: "stripe"`, Budget, read-only)

`POST /v1 { op: "ext", p: "stripe", key, reqs }`: no `host`, `base` or `env`.
`https://api.stripe.com/v1<path>` (`Authorization: Bearer`). Only a restricted
key (`rk_live_…` / `rk_test_…`) is accepted, never a secret key (`sk_`); orOS
always comes here (a key never talks to Stripe from a browser). Only GETs.

| Path | Query |
|---|---|
| `/balance` | none (the connection check) |
| `/balance_transactions` | `limit (≤100), starting_after (txn_…), created[gte], created[lt]` (unix seconds) |

### Enable Banking (`p: "ebank"`, Budget › Banks, read-only)

`POST /v1 { op: "ext", p: "ebank", key, reqs }`: no `host`, `base` or `env`.
`https://api.enablebanking.com<path>` with `Authorization: Bearer <key>`, where
`key` is a JWT (three base64url parts, length capped) the person's device
signed with their own application's private key; the private key never comes
here. orOS calls Enable Banking straight from the browser first and comes here
only when that fails. **Bank data (accounts, transactions) passes through the
relay in plain form; it is never stored or logged.** The writes (`once`)
travel alone in their call and are never retried another way.

| Method | Path | Query / body |
|---|---|---|
| GET | `/application` | none (the connection check) |
| GET | `/aspsps` | `country` (2 letters), `psu_type` (personal, business), `service` (AIS) |
| POST | `/auth` | exactly `access {valid_until}`, `aspsp {name, country}`, `state`, `redirect_url` (only `https://useoros.online/budget/bankback.html`), `psu_type` |
| POST | `/sessions` | exactly `{code}` |
| GET | `/sessions/<uuid>`, `/accounts/<uuid>/balances` | none |
| GET | `/accounts/<uuid>/transactions` | `date_from`, `date_to` (YYYY-MM-DD), `continuation_key`, `transaction_status` (BOOK, PDNG); each once |

### PayPal (`p: "paypal"`, Budget › Banks, read-only)

`POST /v1 { op: "ext", p: "paypal", key, token, reqs }`: `key` = Client ID,
`token` = Secret of the person's own live REST app (each 40–128 of
`A-Za-z0-9_-`). PayPal gives tokens only for client credentials, so at the
start of each call the relay POSTs `https://api-m.paypal.com/v1/oauth2/token`
(Basic id:secret, `grant_type=client_credentials`, manual redirects, the call's
timeout, answer capped at 8 KB) and keeps only `access_token` (anchored, ≤ 4096)
for that call: one token request per call, no retry. Without a token nothing is
sent and each request answers the token's status with a fixed code (`auth`),
never PayPal's body. The token and the Secret are never returned, logged or
put in an error. **Payment data passes through the relay in plain form; it is
never stored or logged.** Always through the relay.

| Method | Path | Query |
|---|---|---|
| GET | `/v1/reporting/transactions` | `start_date`, `end_date` (`YYYY-MM-DDTHH:MM:SS-0000`, start ≤ end, ≤ 31 days apart), `fields` (`all` or `transaction_info,payer_info,cart_info`), `page_size` (1–500), `page` (1–1000), `balance_affecting_records_only` (Y, N); each once |

### Invoice Ninja (`p: "ininja"`, CRM and Budget, read-only)

`POST /v1 { op: "ext", p: "ininja", host, base, key, reqs }`: the person's
own install or `invoicing.co`, so `host` and `base` are checked like
WooCommerce's (public host only). `https://<host><base>/api/v1<path>` with
`X-API-TOKEN: <key>` (32–128 letters and digits) and
`X-Requested-With: XMLHttpRequest`. orOS calls it straight from the browser
first and comes here only when that fails. Only GETs.

| Path | Query |
|---|---|
| `/statics` | none (currency ids → codes) |
| `/clients` | `per_page (≤100), page, status=active` |
| `/payments` | `per_page (≤100), page` |

### Odoo (`p: "odoo"`, CRM, read-only)

`POST /v1 { op: "ext", p: "odoo", host, base, db?, key, reqs }`: the person's
own Odoo (19+, or `<name>.odoo.com`); `host` and `base` checked like
WooCommerce's, `db` (optional, only for Odoo: letters, digits, `._-`) goes
out as `X-Odoo-Database`. `https://<host><base>/json/2<path>` with
`Authorization: Bearer <key>`. Odoo doesn't answer browsers, so orOS comes
here after one direct try. Only `search_read`, as POSTs that read (they may
run side by side), each body exactly one of these (compared as JSON):

| Path | Body |
|---|---|
| `/res.company/search_read` | `fields: ["partner_id"]`, `limit` (1–200) |
| `/res.partner/search_read` | `domain: [["user_ids","=",false]]`, the fixed contact `fields`, `limit` (1–200), `offset`, `order: "id"` |
| `/crm.lead/search_read` | `domain: [["type","=","opportunity"],["active","in",[true,false]]]`, the fixed opportunity `fields`, `limit`, `offset`, `order: "id"` |

### Todoist (`p: "todoist"`, To-Do, read-only)

`POST /v1 { op: "ext", p: "todoist", key, reqs }`: no `host`, `base` or `env`.
`https://api.todoist.com/api/v1<path>` (`Authorization: Bearer`, a personal
API token: 40 hex digits). orOS calls Todoist straight from the browser first
and comes here only when that fails. Only GETs.

| Path | Query |
|---|---|
| `/projects` | `limit (≤200), cursor` |
| `/tasks` | `limit (≤200), cursor` (open tasks only: Todoist's list of tasks) |

- The cursor travels like Pipedrive's (`%2B`, `%2F`, `%3D` only).

### Trello (`p: "trello"`, Kanban, read-only)

`POST /v1 { op: "ext", p: "trello", key, token, reqs }`: no `host`, `base` or `env`.
`https://api.trello.com/1<path>` with `Authorization: OAuth oauth_consumer_key="<key>", oauth_token="<token>"`
(API key: 32 hex digits; token: 64-100 letters and digits). Both are needed
and neither goes in the query (`key=` / `token=` in a path is refused).
Direct first, here only when the browser can't reach Trello. Only GETs.

| Path | Query |
|---|---|
| `/members/me/boards` | `filter=open&fields=name` |
| `/boards/<24 hex>` | `fields=name&lists=open&cards=open&labels=all&checklists=all&card_fields=name,desc,due,idList,idLabels,closed,pos&list_fields=name,closed,pos` (exactly these) |

### GitHub (`p: "github"`, Kanban and To-Do, read-only)

`POST /v1 { op: "ext", p: "github", key, reqs }`: no `host`, `base` or `env`.
`https://api.github.com<path>` with `Authorization: Bearer <token>`,
`X-GitHub-Api-Version: 2022-11-28` and the relay's `User-Agent` (GitHub
refuses calls without one). The token is a personal access token
(`github_pat_…` fine-grained, or classic `ghp_…`). Direct first, here only
when the browser can't reach GitHub. Only GETs.

| Path | Query |
|---|---|
| `/user/repos` | `per_page (≤100), page, sort=updated` |
| `/repos/<owner>/<repo>/issues` | `state=open\|all, per_page (≤100), page` |
| `/issues` | `filter=assigned, state=open, per_page (≤100), page` (the open issues assigned to the token's owner) |

- `<owner>/<repo>` are GitHub's name characters only; `.` and `..` as a part are refused.

### Raindrop.io (`p: "raindrop"`, Bookmarks, read-only)

`POST /v1 { op: "ext", p: "raindrop", key, reqs }`: no `host`, `base` or `env`.
`https://api.raindrop.io/rest/v1<path>` (`Authorization: Bearer`, the test
token of the user's own Raindrop app: 30-80 letters, digits and dashes).
Direct first, here only when the browser can't reach Raindrop. Only GETs.

| Path | Query |
|---|---|
| `/collections` | none |
| `/collections/childrens` | none |
| `/raindrops/0` | `perpage (≤50), page` (collection 0 = every bookmark outside the trash) |

### Notion (`p: "notion"`, Notes and Spreadsheet, read-only)

`POST /v1 { op: "ext", p: "notion", key, reqs }`: no `host`, `base` or `env`.
`https://api.notion.com/v1<path>` with `Authorization: Bearer <secret>` (an
internal integration's secret: `ntn_…` or `secret_…`) and
`Notion-Version: 2022-06-28`. Notion doesn't answer browsers, so orOS always
comes here, up to 5 requests a call with a pause between calls. Read-only:
the integration sees only the pages and databases its owner shared with it.

| Request | Allowed |
|---|---|
| `POST /search` | body exactly `filter: {"property":"object","value":"page"}` or `{"property":"object","value":"database"}` (required), `page_size` (1-100), `start_cursor` (a UUID); nothing else |
| `GET /blocks/<uuid>/children` | `page_size (≤100), start_cursor` (a UUID) |
| `POST /databases/<uuid>/query` | body only `page_size` (1-100) and `start_cursor` (a UUID): no filter, no sort |

### timologisi.online (`p: "tol"`, Invoices → myDATA)

`POST /v1 { op: "ext", p: "tol", env: "test" | "live", key, reqs: [{ m, path, body? }] }`

The host is fixed per `env` (`test` → `provider-dev.timologisi.online`,
`live` → `provider.timologisi.online`), path prefix `/api/v1/Provider`;
`host` / `base` in the body are refused. Auth: header `API-KEY: <key>`
(16-200 chars of `A-Za-z0-9._~+/=-`).

| Method | Path | Query / body |
|---|---|---|
| GET | `/GetCreditsBalance` | |
| GET | `/RequestTransmittedDocs` | `issuerVatNumber, issuedFrom, issuedTo, uid, invoiceMark, series, aa, invoiceType, branch` |
| POST | `/SendInvoices` | `{ invoice: [one document] }` with only the known top-level keys, a known type, a 9-digit issuer ΑΦΜ |

- A SendInvoices travels alone in its call (`reqs` of 1); 64 KB per request body; 65 s per request, 70 s per call (SendInvoices waits for AADE).
- A request never sent because the call's time ran out comes back as `{ err: "skipped" }` (any platform); `timeout` / `network` mean it may have reached the provider.
- The app never retries a SendInvoices: a timeout or network error is reported to the person as "may or may not have arrived" and they look it up first.

## Newsletter: sign-up form and one-click unsubscribe

Needs a D1 database bound as `NL_DB` (`[[d1_databases]]` in
`wrangler.toml`; a binding added only in the dashboard is replaced on
the next deploy). The tables are created on first use. Without the
binding every route below answers 503 (`nostore`) and Newsletter keeps
its e-mail way (subscribe/unsubscribe e-mails read from the Inbox).

Public routes (no Origin check and no CORS: browsers and mail clients
call them; same per-IP rate limit; pages carry no JavaScript, a strict
CSP, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`):

| Route | What it does |
|---|---|
| `POST /nl/s/<k>` | Sign-up form (≤4 KB): `email`, `name?`, `lang?`, honeypot `website`. A checkout sign-up from orOS Connect also has `src=shop`, `ts`, `sig` (HMAC-SHA256 with the shop key, which the relay never sees); well-formed ones go into the sealed sign-up for the list's orOS to check. Stored encrypted for the list (AES-256-GCM, key wrapped with the list's RSA-OAEP-256 public key), then a "check your inbox" page or a 303 to the list's https thank-you page |
| op `nlhook` (app, origin-gated) | Newsletter's signed "issue sent" notice: `{url, body, ts, sig}`; only the fixed notice body (event, list, subject, sent, at, issue, lang), an https public URL, no redirects, 10 s; sent with `X-Oros-Event`, `X-Oros-Timestamp`, `X-Oros-Signature: sha256=…` → `{status}` |
| `GET /nl/u/<k>/<tok>` | A page with one button. Never unsubscribes (link scanners open links) |
| `POST /nl/u/<k>/<tok>` | Unsubscribe: RFC 8058 `List-Unsubscribe=One-Click` or the page's button. Stores only the subscriber's random token, once a day |

At most 2,000 rows wait per list; beyond that nothing more is stored.
A sign-up the list's orOS has not pulled within 90 days is deleted by the
hourly cron (`purgeNl`, worker.js; `NL_LIMITS.keepMs`); unsubscribes wait
until the list pulls them.

App operation `POST /v1 { op: "nl", act, k (16 a-z0-9), sec (32 A-Za-z0-9) }`:

| act | Extra fields | Returns |
|---|---|---|
| `reg` | `pub` (RSA-OAEP-256 JWK, 2048-bit), `back` ("" or https ≤300), `oc?` (0 or 1, anything else 400) | `{ ok }`. A new `k` takes this `sec` (only its SHA-256 is kept; at most 5,000 lists); an existing one needs the same `sec`. `oc: 1` = one-click unsubscribe only: `POST /nl/s/<k>` then gets exactly the unknown-list answer and nothing is stored; `oc: 0` opens the form; left out keeps it (a new list 0). Column `nl_list.oc` is added lazily on a table from before (MV-1 W3) |
| `pull` | `after` (row id) | `{ rows[{ id, kind: "s"\|"u", v, at }], more }` (≤200) |
| `ack` | `upto` (row id) | `{ n }`: deletes the list's rows up to that id |
| `drop` | | `{ ok }`: deletes the list and its rows |

Errors: `nostore` (503), `auth` (403, wrong `sec`), `gone` (404,
unknown `k`), `full`, `bad-request`.

## CRM: web form (`/crm/f/`)

A contact form the user pastes into their own website. Same D1 binding
`NL_DB` as Newsletter (no new binding), its own tables `crm_form`
(k, pub, SHA-256 of sec, back, at, day, n) and `crm_q` (id, k, v, at),
created on first use. It reuses Newsletter's helpers (seal, secret
check, e-mail check, honeypot, page). Without the binding the form
answers 503 "not available" and the op 503 `nostore`; any D1 failure is
also a 503, never an exception.

| Route | What it does |
|---|---|
| `POST /crm/f/<k>` | Contact form (≤20 KB, `application/x-www-form-urlencoded`): `email` (required, ≤200, Newsletter's check), `name?`, `phone?`, `company?` (≤200, one line), `message?` (≤2000, line breaks kept), `lang?` (en/el), honeypot `website`. Control characters are stripped. Sealed for the form (AES-256-GCM, key wrapped with the form's RSA-OAEP-256 public key); in clear only the form key and the time. Answer: a fixed thank-you page (EN/EL) or a 303 to the form's registered https `back` (never taken from the request). Nothing the visitor sent is echoed |

No Origin check and no CORS, like `/nl/`; the same per-IP rate limit.
At most 500 messages wait per form and 100 are stored per form per
UTC day (`crm_form.day`, `n`); beyond either the visitor still gets the
thank-you page and nothing is stored. Messages older than 30 days are
deleted on every form POST and every op call, picked up or not.
Payloads are never logged.

App operation `POST /v1 { op: "crmf", act, k (16 a-z0-9), sec (32 A-Za-z0-9) }`:

| act | Extra fields | Returns |
|---|---|---|
| `reg` | `pub` (RSA-OAEP-256 JWK, 2048-bit), `back` ("" or https ≤300) | `{ ok }`. A new `k` takes this `sec` (at most 5,000 forms); an existing one needs the same `sec` |
| `pull` | `after` (row id) | `{ rows[{ id, v, at }], more }` (≤100) |
| `ack` | `upto` (row id) | `{ n }`: deletes the form's rows up to that id |
| `drop` | | `{ ok }`: deletes the form and its rows |

Errors: `nostore` (503: no binding or a D1 failure), `auth` (403),
`gone` (404), `full`, `bad-request`. Tests: `tests/crm-form-relay.test.js`.

## Forms: published forms (`/fm/`, op `frm`)

The Forms app publishes a form here; people fill it in on
`https://useoros.online/forms/f/#<k>.<key>`. Same D1 binding `NL_DB`,
own tables `frm_form` (k, SHA-256 of sec, def, open, close, cap,
taken, day counters, waiting count and bytes, report counters, push
target), `frm_q` (id, k, v, n, w, at), `frm_rep` (k, hashed reporter,
at) and `frm_tot` (one row: forms and bytes stored). The relay never
sees anything in clear: `def` is AES-256-GCM with a key that lives only
in the link's `#` part (AAD `orOS-forms|<k>`), and every answer `v` is
sealed in the person's browser to the form's RSA-OAEP-256 public key
(the Newsletter seal). Caps are kept in counter rows; public paths never
COUNT. Without the binding the public routes answer 503 `off` and the
op 503 `nostore`; a D1 failure is a 503 too, never its text.

| Route | What it does |
|---|---|
| `GET /fm/<k>` | `{ def, open, cap?, taken?, maxSeats? }` (60 a minute per IP) |
| `POST /fm/<k>` | `text/plain` JSON ≤20 KB: `{ v, hp?, yes?, seats? }`. `{ ok }`, `{ ok, wait }` (a "yes" takes 1..`maxSeats` seats with one conditional UPDATE, so racing answers cannot pass `cap`; one that does not fit goes on the waiting list; 3 "yes" a day per IP on a seat form), `{ e: "closed" }`, `{ e: "busy" }`. Honeypot `hp`: the usual answer, nothing kept. 5 a minute and 20 a day per IP and form; 500 a day, 1,000 or 5 MB waiting per form; 150 MB in all (507 `full`) |
| `POST /fm/<k>/report` | `{ ok }`. One report per IP, form and UTC day (stored as a hash only); the third in a day closes the form (`rep`) until the owner opens it again |

CORS only for `https://useoros.online` (`FORMS_ORIGINS` overrides it);
any other Origin gets 403. A missing form and a wrong secret look the
same (`gone`). When an answer or a report arrives and the owner turned
on push, the relay wakes the owner's device through the `push` Durable
Object (`{act:"wake", wt, ct}`) at most every 15 minutes; a `gone` from
it clears the target.

App operation `POST /v1 { op: "frm", act, k, sec }`:

| act | Extra fields | Returns |
|---|---|---|
| `put` | `def` (≤64 KB), `open?`, `close?` (ms), `cap?`, `maxSeats?` (1..21, default 4) | `{ ok }`: a new `k` takes this `sec` (at most 5,000 forms); an existing one needs the same `sec` and replaces `def` |
| `upd` | `open?`, `close?`, `cap?`, `maxSeats?`, `taken?`, `push?` ({pid, wt, ct} or null) | `{ ok }`; opening clears the report count; `taken` is kept within 0..`cap` |
| `peek` | | `{ n, open, rep }` |
| `pull` | `after` (row id) | `{ rows[{ id, v, at, w? }], more, open, rep, taken }` (≤100) |
| `ack` | `upto` (row id) | `{ n }`: deletes the rows up to that id |
| `drop` | | `{ ok }`: deletes the form and its rows |

The cron removes answers older than 30 days, forms
closed for 30 days and forms no device pulled for 90 days. Payloads are
never logged. Tests: `tests/forms-relay.test.js`.

## Send to someone: links with an expiry (`/s/`, op `shr`)

For items too big for a link, or when the sender wants an expiry and a
way to take the link back. The sender's browser encrypts the item
(AES-256-GCM, a random key that lives only in the link's `#fragment`)
and splits it into pieces of at most 256 KiB. The relay only stores
the pieces and never sees a key.

In clear: the id (16 random bytes, base64url), the expiry, the
declared size, the number of pieces, the time, SHA-256 of the upload
token and SHA-256 of the sender's revoke secret. Nothing else, and no
IP in the database.

| Call | What |
|---|---|
| `POST /v1 {op:"shr", act:"new", id, delh, exp, n, size}` | Reserves the item. `delh` = SHA-256 hex of the revoke secret, `exp` ≤ now + 30 days, `n` 1–200, `size` ≤ 25 MB. Answers `{tok}` (32 random bytes, valid for one hour, kept only as SHA-256) |
| `PUT /s/<id>/<i>` | One piece, `Authorization: Bearer <tok>`, only from `ALLOWED_ORIGINS`. `0 ≤ i < n`, each piece once (409), the total never above `size` (413) |
| `POST /v1 {op:"shr", act:"fin", id, tok}` | Needs all `n` pieces and exactly `size` bytes; then the item can be read. Answers `{exp}` |
| `GET /s/<id>/<i>` | One piece, `application/octet-stream`, `nosniff`, `Content-Disposition: attachment`, `Content-Security-Policy: sandbox`, `Cache-Control: no-store`; CORS only for `ALLOWED_ORIGINS`. The same 404 for missing, expired, revoked and not finished |
| `POST /v1 {op:"shr", act:"del", id, del}` | Revoke: deletes everything when SHA-256(`del`) matches. Always `{ok:true}` |
| `POST /v1 {op:"shr", act:"box", exp, boxes:[{id, rh, wh}]}` | Reply boxes (Scanner & PDF signature requests): 1–20 per call, `exp` ≤ now + 120 days, `rh`/`wh` = SHA-256 hex of the read and the write token (made in the sender's browser). Each box reserves 64 KB in the store total. Answers `{exp}`; an id in use: 409, and none of the call's boxes stays |
| `PUT /s/<box>/0` | The answer, once: `Authorization: Bearer <write token>`, at most 64 KB. A second write: 409. A wrong token or an expired box: the same 404 as no box |
| `POST /v1 {op:"shr", act:"boxes", boxes:[{id, rt}]}` | Up to 50 boxes asked about in one call: `{st: {id: "wait" \| "ready" \| "gone"}}` (a wrong read token is `gone`). 30 calls per client IP per minute |
| `GET /s/<box>/0` | The answer, with `Authorization: Bearer <read token>` only (the write token reads nothing). The box goes with `del` and its read token |

Limits: 25 MB per item, 400 MB in all (declared sizes, counted at
`new`; answer 507 `full`), 20 items and 100 MB per client IP per day,
300 PUT and 600 GET per client IP per minute (separate from `/v1`).
The store total is one row (`shr_tot`, seeded once from the table),
moved by every insert and delete, so `new` never sums `shr_obj`.
A waiting reply box is a row with `n = -1`: the purge of unfinished
uploads leaves it alone; it goes at its own expiry or on `del`.
Expired items and uploads unfinished after an hour are deleted by the
hourly cron (`scheduled()` → `purgeShares`, in batches) and on every
`new`. The relay cannot check what it stores (that is the point); the
short expiry, the caps and the attachment/sandbox headers keep it from
being a general file host.

Turning it on (once): a D1 database `oros-share` (Workers & Pages → D1
→ Create), bound as `SHR_DB` in `wrangler.toml` (done for the orOS
relay). The tables are created on first use. Without the binding the op and `/s/` answer
503 `nostore`.

Tests: `tests/share-relay.test.js` (an in-memory D1 that knows exactly
the statements in `SHR_SQL`, `tests/shr-fake.js`) and
`tests/share-box.test.js` (reply boxes on a real SQLite).

## Send to someone: song link previews (`/p/`)
`GET|HEAD /p/1.<base64url deflate-raw JSON>` (`relay/preview.js`, BR-SHARE-PREVIEW, Music share wave 2). Chat apps never see a share link's `#fragment`, so for an unlocked song (kind `track`) the sender may give this link instead: the relay answers with Open Graph / Twitter tags (title · artist, album · licence, the cover's own address) and a meta refresh plus a link to `https://useoros.online/share/#<the same code>`.
- **Privacy.** The song's details reach the relay in the path (the share window says so and the person can untick it). Nothing is stored, logged or fetched: no D1, no Durable Object, the cover is only named in `og:image`, never proxied.
- **Checks (Mail thread, 2026-11-07).** GET/HEAD only (405 otherwise); path ≤ 4 KB and no query; code `^1\.[A-Za-z0-9_-]+$` checked before decoding, so a locked code (`p1.`, `q1.`) or a relay code is never parsed; inflate stopped past 16 KB; kind `track` only, through `normTrack` (a copy of `share/kinds.js`, parity-tested). Anything else is a 302 to `/share/` that echoes nothing of the code. Fields: control and bidi characters out, caps 120 / 120 / 120 / 60, HTML-escaped. Cover: https, host `archive.org`, `jamendo.com`, `ccmixter.org`, `openverse.org`, `freesound.org`, `wikimedia.org` or a subdomain, no userinfo or port, ≤ 512 characters; else the orOS picture. The forward address is rebuilt from the checked code.
- **Headers.** `text/html; charset=utf-8`, `nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, CSP `default-src 'none'; img-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` (no script, no style), `Cache-Control: public, max-age=86400`. Own per-IP limit, 120 a minute per isolate (429). Fixed texts; nothing throws out of `handle()` (503 "unavailable").
- **Tests** `tests/share-preview.test.js`.

### Short links (`/p/s.<id>`, BR-SHARE-SHORT, 2026-11-08)
`POST /v1 { op:"shl", code:"1.…" }` → `{ id:"s.<10 base64url>" }`; the link is `https://<relay>/p/<id>` (`relay/short.js`). Design and checks OK'd by the Mail thread 2026-11-08.
- **What is kept.** D1 `SHR_DB`, table `shl_link (id, k, d, size, at, last)`: the song's (or list's) NORMALIZED JSON after `normTrack` / `normTracks` (≤ 16 KB), never the sender's bytes; `at` made, `last` opened (updated at most once a day). No IP, user agent or other time. `shl_day (day, n)` counts new rows per UTC day (old days removed by the cron).
- **Id.** `"s." +` the first 10 base64url characters of SHA-256 of `kind + "\n" + normalized JSON`: the same song is the same id (dedupe). An id held by other content answers 409 `conflict`; nothing is overwritten.
- **Input.** Origin-gated like every `/v1` op; code ≤ 4000 characters, read by preview.js `songOf` (same checks as `/p/1.`: `1.` only so locked codes are refused, 16 KB inflate cap, kinds `track` / `tracks`, ≤ 200 songs); 400 `song` otherwise.
- **Limits.** Per IP, own counters per isolate: 10 a minute, 100 a UTC day (429 `rate`); all senders: 5000 new rows a UTC day, kept in D1 (429 `rate`). Caps: 200,000 rows, 64 MB of JSON, and the share store's 400 MB total, which `SHR_SQL.used` counts for links with an expiry and short links together: 507 `full`, nothing evicted early. The short-link totals live in one row, `shl_tot (c, s)`, moved in the same batch as each insert (only when the insert made a row) and each purge removal, so no statement counts or sums `shl_link` (D1 bills rows read; tested).
- **Expiry.** The hourly cron (`purgeShort`, worker.js) deletes links nobody opened for 365 days; a GET of such a link is already a plain 302. There is no take-back: the share window says the short link is public and cannot be taken back.
- **GET.** `^s\.[A-Za-z0-9_-]{10}$` only; unknown, expired or a row that no longer normalizes → plain 302 to `/share/`. The stored JSON goes through the normalizers again, the forward `1.` code is rebuilt from it, and the page is `pageFor()` (same escaping and headers as above). D1 trouble: 503 with fixed text. Long `/p/1.` links are unchanged.
- **Tests** `tests/share-short.test.js` (real SQLite behind a D1-shaped adapter).

## Studio Remote: meeting rooms (`/rt/`)

Studio's remote control (`studio/remote.js`) lets a tablet or phone
drive Studio on a PC. The two devices find each other here, swap their
WebRTC offer and answer, and then talk directly. When a direct link is
not possible (a VPN, different networks) they keep talking through the
room instead.

`GET /rt/<room>` with `Upgrade: websocket`, where `<room>` is 64
lowercase hex characters (a SHA-256 of the pairing code). Allowed origins and the rate limit apply as for
`/v1`, and the orOS on the person's own computer (`LOCAL_ORIGINS`,
`http://localhost:47800`: installed orOS, Portable, USB) may open rooms
too, so Sync's "Add a browser" (`pair.js`, PAIR-1) works there (PAIR-LOCAL). One Durable Object (`RemoteRoom`, binding `REMOTE`) per room:

- At most two sockets; a third gets 409.
- Text frames up to 16 KB are passed to the other socket as they are.
  Both sides encrypt them (AES-GCM, key from the code with PBKDF2).
  A 6-digit code can be found from a room id by trying all of them, so
  this keeps out casual eyes, not someone who reads room ids; Studio's
  real guard is that the PC must press Allow for each new device and
  then refuses any other. Binary frames close the socket with
  1003, larger ones with 1009, more than 400 frames in 10 s with 1008.
- A bare `ping` frame is answered `pong` by the runtime itself
  (WebSocket auto-response), so keep-alives on a direct link do not wake
  the room.
- The room tells each side `{"sys":"wait"}`, `{"sys":"peer"}` or
  `{"sys":"left"}`.
- Nothing is stored. An alarm closes the room after 120 s without a frame.

Answers: 404 (bad room), 403 (origin), 429 (rate), 426 (not a
WebSocket), 503 (no `REMOTE` binding), 502 (the room could not be reached). Tests: `tests/remote-relay.test.js`.

The Durable Object is declared at the top level of `wrangler.toml`
(binding plus a `new_sqlite_classes` migration, free plan), so the
normal deploy from `main` creates it. The room reads no env and no
secrets, and never logs frames.

## Households (`/h/`)

The Household app (`household/`, engine `household/engine.js` in the
shell) lets people who live together share documents, such as To-Do
lists, each from their own orOS. The relay keeps a household's box; it
never sees a key or a readable byte. Contract: OROS_BIBLE.md, BR-HH.

One Durable Object (`HouseBox`, binding `HOUSE`, SQLite) per household,
addressed `/h/<box>` where `<box>` is 22 base64url characters made on
a device. Allowed origins apply, with a per-IP limit of 240 requests a
minute and 10 new boxes a day.

- **Who may do what.** The box keeps sha256 of the write token
  (`HMAC-SHA256(K, "oros-household/write")`, sent as a Bearer token)
  and of the last 20 tokens, and sha256 of the admin token (header
  `X-HH-Admin`). An invite secret (`Authorization: Invite …`) may only
  file a join request or read its own answer.
- **Documents** (`GET/PUT/DELETE /h/<box>/d/<id>`): opaque bytes, at
  most 300 KB each, 64 per box and 5 MB in all. Every write names the
  revision it read (`If-Match`); a stale one gets 412 with the current
  revision, so a device merges and tries again.
- **Invites and joins:** at most 5 open invites (≤ 30 days, ≤ 20 uses)
  and 10 waiting requests (kept 7 days, 4 KB each); answers ≤ 8 KB.
- **Keys:** `rot` (admin) swaps the write token for a new key epoch and
  leaves one sealed envelope per member (at most 12).
- **Live notices:** `GET /h/<box>/ws` with the subprotocols `hh1` and
  `w.<token>`, at most 40 sockets. The hibernating socket only says what
  changed (`{k, r}`, `{q:1}`, `{e}`, `{x:1}`); the devices then fetch.
- **Wakes with orOS closed** (optional, per device): `POST /h/<box>/p`
  `{ pid, wt, ct }` (current write token) keeps a device's push box id,
  a wake token issued by that push box (`wtok`, it can only `wake`) and
  one packet the device encrypted for itself ("something changed in …");
  `DELETE /h/<box>/p/<pid>` removes it. At most 24 rows, never returned
  by any request, all cleared by a `rot`. A document PUT or DELETE marks
  every other row due (the writer names itself with `X-HH-Dev: <pid>`);
  two minutes later the box's alarm calls each due device's `PushBox`
  (stub to stub, no outbound fetch from the house box) with
  `{ act: "wake", wt, ct }`, at most once per device per 15 minutes; a
  `gone` answer deletes the row, a failed call is not retried. The same
  alarm keeps the idle deadline, each with its own time.
- **Budget and clean-up:** 120 writes a minute per box; an alarm wipes
  a box nobody has opened for 180 days. Nothing is logged.

Answers: 400 (bad request), 403 (origin), 404 (no box, nothing there,
or a wrong token: a wrong token looks exactly like a missing box), 409
(box exists), 410 (join request refused), 412 (stale revision or key
epoch), 413 (too big or full), 426 (not a WebSocket), 428 (a write
without the revision it read), 429 (rate or too many invites, requests,
sockets), 503 (no `HOUSE` binding). Tests: `tests/house-relay.test.js`
and, with the real engine, `tests/household-engine.test.js`.

Like the other Durable Objects, `HouseBox` is declared at the top level
of `wrangler.toml` (binding plus a `new_sqlite_classes` migration
`house-v1`, free plan), so the normal deploy from `main` creates it.

## Notifications with orOS closed (op `push`)

Optional, off by default: a device turns it on in Settings ›
Notifications. That device then has a box here, one SQLite Durable
Object (`PushBox`, binding `PUSH`) named by a random id the page made.
The box holds the device's push endpoint and its next reminders.

The page encrypts every reminder itself (RFC 8291, aes128gcm, with the
subscription's own keys) before it is sent. A box therefore keeps only an
opaque key, a time, a TTL and a packet it cannot read. At that time its
alarm signs a VAPID token (RFC 8292, ES256) and POSTs the packet to the
push service: Google FCM for Chrome and Android, Microsoft WNS for Edge,
Mozilla for Firefox. The service wakes the device's service worker.
These services see the endpoint, the time and the size, never the
content. No cron job and no D1 are involved: each box sets one alarm,
for its next reminder.

| act | Fields | Returns |
|---|---|---|
| `key` | | `{ key }`, the VAPID public key for `pushManager.subscribe` |
| `sub` | `id`, `tok`, `endpoint` | `{ ok }` (creates the box, or changes the endpoint of the same `tok`) |
| `set` | `id`, `tok`, `items[{ k, at, ct, ttl? }]` | `{ n }`. The whole schedule, replaced in one transaction. |
| `test` | `id`, `tok`, `ct` | `{ sent }` (one packet now) |
| `del` | `id`, `tok` | `{ ok }` (the box is erased) |
| `wtok` | `id`, `tok` | `{ wt }`, a wake token for a household box (at most 6 per box; kept as SHA-256) |
| `wdel` | `id`, `tok`, `wt` | `{ ok }` (that wake token no longer works) |

`wake` is not on the public route: only a household box sends it, stub
to stub, with a wake token this box issued and the device's own packet.
It is sent at once with `Urgency: normal` and TTL 900, at most once per
15 minutes per box, and never moves the box's idle deadline.

Rules:
- `id` is exactly 22 base64url characters and `tok` exactly 43, both
  from the page's `crypto.getRandomValues`. The box keeps only the
  SHA-256 of `tok` and compares it in constant time. A wrong `tok` and a
  missing box get the same answer, `gone`.
- The endpoint is parsed with `URL`. It must be https, with no port, no
  user or password and no fragment, and its path must match
  `^/[A-Za-z0-9._~:/%-]+$` (≤ 1 KB). The host must be one of
  `fcm.googleapis.com`, `updates.push.services.mozilla.com`,
  `web.push.apple.com`, or end in `.push.services.mozilla.com`,
  `.notify.windows.com` or `.push.apple.com`. The endpoint is checked at
  `sub` and again before every send. Redirects are never followed
  (`redirect: "manual"`).
- Limits: 300 reminders, each packet ≤ 4096 base64url characters
  (about 3 KB). `at` is at most 8 days ahead and `ttl` 60–3600 s
  (default 900). `sub` is allowed 5 times per IP per day, `test` once
  per box per 30 s and `set` 60 times per box per hour.
- The push request carries `TTL` and `Urgency: high`, and a VAPID JWT
  with `aud` = the endpoint's origin and `exp` 12 h ahead, cached in the
  box's memory.
- What the push service answers:
  - 2xx: sent.
  - 404 or 410: the subscription is dead and the box deletes itself.
  - 429 or 5xx: tried again in 30 s, then in 2 min, then dropped.
  - Anything else (413, other 4xx, a redirect): that reminder is dropped.
- A reminder more than 10 minutes late when the alarm runs (the relay
  was down) is dropped, never rung late. The device's own engine shows
  missed items the next time orOS opens.
- A box with no `set` for 30 days deletes itself (`deleteAll` +
  `deleteAlarm`).
- Errors are fixed codes (`nopush`, `gone`, `rate`, `bad-request`,
  `nostore`). They never carry an exception's text or the push service's
  body. Nothing is logged.

Secrets (Cloudflare dashboard → the Worker → Settings → Variables and
Secrets, type *Secret*):
- `VAPID_PRIVATE`: the P-256 key pair as a JWK, `{"kty":"EC","crv":"P-256","d":…,"x":…,"y":…}`.
- `VAPID_SUBJECT`: `mailto:` + an address the push services can write to.

Without them every `push` request answers 503 `nopush`, and Settings
shows the switch as unavailable.

## Automations: incoming webhooks (`/wh/`, op `hook`)

Optional, off by default: a device turns it on in Automations. It then
has a box here, one SQLite Durable Object (`HookBox`, binding `HOOK`,
migration `hook-v1`) named by a random 22-character id the page made,
and a secret address `https://<relay>/wh/<id>.<sec>` (sec: 43 random
base64url characters) that any service can POST a small JSON object to.
Rules with "When a webhook arrives" then run on that device.

**What the relay sees.** The sender posts plain JSON over HTTPS, so the
Worker sees it in memory as it arrives. It encrypts it at once to the
device's own P-256 key (RFC 8291, aes128gcm, the scheme `webpush.js`
uses) and stores only that ciphertext. It never stores the plain text,
never puts it in an error and never logs it. The box keeps the address
secret and the read token only as SHA-256, compared in constant time.

Ingress, `POST /wh/<id>.<sec>`: no Origin check and no CORS (servers
post, not pages). The body is read with a streaming cap of 4 KB and must
be a JSON object. The answer is a status with an empty body and
`Cache-Control: no-store`: `202` stored, `400` not a JSON object, `404`
no box, wrong secret or expired (all the same), `405` not POST, `413`
over 4 KB, `429` rate (30 per minute per sender IP, per isolate; 30 per
minute and 500 per day per box) or a full queue (100 items or 256 KB).
A full queue never drops older items.

| act | Fields | Returns |
|---|---|---|
| `new` | `id`, `tok`, `wh` (SHA-256 hex of sec), `key` (P-256 public, 65 bytes b64url), `auth` (16 bytes b64url) | `{ exp }`. Five per IP per day (per isolate). |
| `pull` | `id`, `tok` | `{ items[{ i, at, ct }], exp }`, the oldest 50, still encrypted. They stay until acked, so a lost pull loses nothing. |
| `ack` | `id`, `tok`, `ids[]` | `{ ok }` (those items are deleted) |
| `renew` | `id`, `tok` | `{ exp }`, 7 more days. The device renews once a day while orOS is open. |
| `rot` | `id`, `tok`, `wh` | `{ ok }`: a new address; the old one answers 404 and the queue is wiped |
| `del` | `id`, `tok` | `{ ok }` (the box is erased) |

A wrong `tok`, a missing box and an expired box all answer 404 `gone`.
The op never carries the address secret, only its hash at `new` and
`rot`. The box's alarm erases it at expiry. Only `new` creates the
box's tables; every other request to an unknown id only reads
`sqlite_master` and writes nothing, and an erased box keeps no schema,
so random `/wh/` addresses cannot fill Durable Object storage. Without the `HOOK` binding
the op answers 503 `nohook` and `/wh/` answers 503. Tests:
`tests/hook-relay.test.js`.

## orOS Gate (`/mcp`, `/gate/`)

Claude reads a person's orOS through their own open orOS and changes
Budget and Kanban where the person's switches allow it, unless they paused changes (5.78.00). The person adds `https://<this worker>/mcp` as a custom
connector in claude.ai; nothing else is configured here. Contract:
OROS_BIBLE.md, BR-GATE.

One Durable Object (`GateBox`, binding `GATE`, SQLite, key-value API)
per gate, addressed by a 22-character id the device made. It keeps only
SHA-256 hashes: of the device token, of each authorization code, access
and refresh token (`t:<hash>`), plus the last-use time and a minute
counter. No orOS data in the clear, no request or answer, nothing logged.

- **Public routes** (Claude's servers call them, no Origin check, 120
  per IP a minute per isolate): `/.well-known/oauth-protected-resource`
  (also `/mcp` suffix) and `/.well-known/oauth-authorization-server`;
  `POST /gate/register` (dynamic client registration, public clients
  only, stateless: the client id is not stored); `GET /gate/authorize`
  (only `response_type=code`, `code_challenge_method=S256`, a
  `redirect_uri` from the exact list `REDIRECTS`, the claude.ai and
  claude.com MCP callbacks) answers a small page (5.67.00) with a pairing
  code `XXXX-XXXX` and a link to `https://useoros.online/?gate=…`; the
  person allows it either by that link or by typing the code into any
  orOS whose gate is on (the installed orOS, Portable and USB have their
  own browser, which Claude's page cannot open). The page refreshes
  itself (`GET /gate/pair?p=<code>&k=<page secret>`) and goes back to
  Claude once orOS allowed it. The sign-in waits in a box of its own
  (`pair:<code>`: redirect, state, PKCE challenge, sha256 of the page
  secret), 10 minutes, then wipes itself; `POST /gate/token` (`authorization_code`
  with the PKCE verifier and the same redirect, a code is single-use;
  `refresh_token` rotates); `POST /mcp` (Bearer `<id>.<secret>`; 401
  with `WWW-Authenticate: Bearer resource_metadata=…` otherwise).
- **MCP:** JSON-RPC 2.0, `initialize`, `ping`, `tools/list`,
  `tools/call`, notifications get 202. Read tools (`readOnlyHint`):
  `list_apps`, `search_data`, `app_summary`, `budget_lines`,
  `invoice_list`, `stock_items`, `publish_titles`; change tools:
  `budget_add`, `budget_change`, `budget_delete` (destructive),
  `kanban_add_cards`, `kanban_move_cards`, `kanban_change_card`,
  `kanban_add_columns` (5.72.00), `kanban_add_board` (KB-BOARD). The
  relay only describes them; the device checks every call again (the
  app's level, a pause, the lock) and asks the person itself
  before more than 5 deletions. With orOS closed, a queued
  `kanban_add_board`, `kanban_add_columns` or `kanban_add_cards`
  answers with p- refs (`p-<change id>.<n>`: board .0, its columns
  .1…, added columns and cards by position) that the other kanban
  tools take; the closed checks read them, and the device maps them
  to the real ids from the change record of the add (KB-PREF).
  `add_labels` with a colour recolours a label the board has
  (KB-RECOLOR); `adopt_by_text` gives a key to the one keyless card
  with the same text (KB-ADOPT); both wait for `KB_PREF_MV` when queued.
- **Closed answers name the gate (GATE-WHO):** with orOS closed every
  answer has a text part «[orOS Gate abc123: an orOS last reached this
  gate <time>, from <device>]»; the device name lives only in the sealed
  copy (`dv`). Folder questions that wait show in waiting_changes and
  change_history (FOLDER-WAIT).
- **The tool list's version (GL-VER):** `TOOLS_VER` is a short hash of
  `TOOLS`; `gate_tools`' description names it and every answer carries
  `VER_NOTE` with the live one, so a conversation with an older list
  sees the difference and looks at `gate_tools`.
- **The device's tools (GATE-ACT):** on `tools/list` the box also asks
  the open device for its own tools (`{ n: "__tools" }`, 6 s): the
  Assistant's `read_item`, `create_items`, `change_item`,
  `link_contact`, `link_items`, `change_history`, `undo_change` for the
  everyday apps. The cleaned list is kept as `devtools` (≤ 20 tools,
  lower-case names, an object schema, ≤ 120 kB) for when the device is
  closed. The relay's own tools come first and a device tool with one
  of their names is dropped. `tools/call` takes those names too, and
  refuses an `app` / `apps` argument that names a never-offered app
  (`NEVER_APPS`, the same list as orOS's `NEVER`).
  With orOS closed, a device tool marked read-only answers from the
  copy when it holds that call, `create_items` waits in the queue (its
  app is `args.app`), and the other device tools need orOS open.
- **orOS closed (5.80.00):** an open device sends, after each change
  and every 30 minutes, an encrypted copy of the answers it would give
  (`copy` + chunks `s:<i>`, ≤ 900 KB, AES-GCM with the gate key K that
  the owner's devices share through orOS sync). The box never keeps K: it
  keeps K wrapped under each live token of Claude's (`kw:<sha256 of the
  token>`, key = SHA-256("orOS-gate-kw|" + token)); a new token gets K
  from the old refresh token's wrap or from an open device (`_key` over
  its socket). With no device open, read tools answer from the copy
  (dated), change tools wait encrypted in `q:<id>` (≤ 50; deletions are
  refused) and go to the first device that connects, which applies them
  and acks (`cqa`). 7 days without an open device, or `revoke`, wipe the
  copy, the queue and the wraps; the device makes a new K on revoke.
- **orOS asleep (6.01.02):** a socket with no sign of life for 150 s
  (no ping answered by the platform, no message) counts as closed, so a
  phone that froze orOS in the background never makes Claude wait. A
  call that gets no answer in 25 s goes the closed way too: reads from
  the copy, a change waits in `q:<call id>` and goes to no other device
  for 120 s (`nb`); any late answer of the device except `late` (never
  started) removes it. Each call carries `dl` (the box's deadline) and the
  box sends `{hi: now}` on connect, so the device never starts a call it
  reads too late.
- **Whose relay:** everyone on useoros.online uses this one, each with
  their own box. A person whose Mail is set up with their own relay
  gets their gate there (deploy this Worker, `ALLOWED_ORIGINS` with the
  orOS address they use).
- **From orOS only** (allowed origins, plus `LOCAL_ORIGINS` =
  `http://localhost:47800`, the address of orOS Portable, USB and the
  installed orOS): `POST /gate/dev` `{ act: new | code | pair | revoke |
  info | del }` with the device token (`pair` takes `pc`, the code from
  the page; at most 5 wrong codes per gate in 10 minutes), and `GET
  /gate/ws/<id>` with the subprotocols `gt1` and `t.<token>`. One socket
  per gate: a newer one closes the older (4001); `del` wipes the box and
  closes it (4004).
- **Several devices (5.73.00):** up to 5 per gate. `invite` (an existing
  device) makes a join code, `XXXX-XXXX`, 10 minutes, one use, held by a
  join box `join:<code>`. `join { jc, th }` (no id) adds the new device's
  token hash and answers the gate id and the app levels. One socket per
  device; a call goes to a device with orOS on screen (`v1` / `v0`
  messages) first, else the newest socket. `del` removes one device; the
  last one wipes the box.
- **Shared app switches (5.77.00):** a device sends `{"lv": {...}}` on
  its socket when the owner changes an app switch; the box keeps the
  newest set (`meta.lv`, cleaned; only from a socket of one of its
  devices), sends it to the other sockets and to every device as it
  connects. Each device checks it again. `invite` also answers
  `devices`, so the inviting device can say when the new one joined.
- **Seat (5.77.00):** `seat { tok, sh }` keeps the hash of a secret the
  devices share through orOS's encrypted sync; `sit { id, ss, th }` (no
  token) adds a device that knows the secret (wrong ones count against
  `pairTries`) and answers the shared switches.
- **Limits (`GATE_LIMITS`):** request 64 KB, an answer from the device
  900 KB, 25 s for the device to answer, 60 tool calls a minute per
  gate, codes 5 minutes, access tokens 1 hour, refresh tokens 30 days
  (renewed on use), 40 live tokens per gate, a gate nobody used for 180
  days wipes itself (alarm).
- **Errors** never carry exception text. No device online answers a
  tool error ("orOS is not open"), not an HTTP error, so Claude can say
  so.

The answer passes through this Worker's memory as plain text on its way
to Claude; that is the price of a live gate (the alternative, an
encrypted nightly snapshot, is to be revisited after 2027-01-01). Tests:
`tests/gate-relay.test.js` (relay) and `tests/gate-core.test.js` (device).
`GateBox` is declared at the top level of `wrangler.toml` (binding plus
a `new_sqlite_classes` migration `gate-v1`), so the normal deploy from
`main` creates it.

## Sync through WebDAV: pass-through (`/dav`)

Optional, off by default: the user turns it on in Settings › Sync when
their WebDAV server (Synology, ownCloud, Nextcloud without the
WebAppPassword app) sends no CORS headers. orOS then sends the same
WebDAV request to `/dav`, with the server's full address in the header
`X-Oros-Target`, and gets the server's answer back. The sync data is
end-to-end encrypted before it leaves the browser; the app password in
`Authorization` passes through on every request and is never logged or
stored.

- Target: `https` only, no user name or `#`, a public host name (the
  same `validHost` check, so no IP literals and no local names), port
  443, 5006 (Synology), 8443 or 9443. Workers reach any port on a host
  that is not behind Cloudflare's proxy (`allow_custom_ports`, on since
  compatibility date 2024-09-02); a server behind the proxy only on the
  proxy's own ports.
- Methods `GET HEAD PUT DELETE MKCOL PROPFIND REPORT COPY MOVE`; `POST` only to
  a path ending in `/index.php/login/v2` or `/index.php/login/v2/poll`
  (Nextcloud Login Flow v2, answer capped at 64 KB, 10 a minute per IP).
- Request headers: exactly `Authorization, Content-Type, Content-Length,
  Depth, Destination, Overwrite, If-Match, If-None-Match,
  OCS-APIRequest, Prefer, Brief`; everything else (cookies, `Origin`, `Referer`,
  `CF-*`, `X-Forwarded-*`) is dropped. `Destination` must be on the
  target's own origin.
- Answer headers: only `Content-Type, Content-Length, ETag,
  Last-Modified, DAV, OC-ETag, OC-FileId`, plus `nosniff` and
  `Cache-Control: no-store`; never `Set-Cookie`.
- `PUT` needs `Content-Length` and at most 95 MB (Cloudflare takes
  100 MB); the body streams through, nothing is buffered. Bigger Vault
  files go to Nextcloud in 10 MB pieces (chunked upload) anyway.
- Redirects are not followed and not answered as redirects (the browser
  would follow one itself): `200` with `X-Oros-Status` and
  `X-Oros-Location`.
- Relay refusals: status + `X-Oros-Error` with a fixed code (`origin`,
  `bad-target`, `port`, `method`, `length`, `too-big`, `rate`,
  `timeout`, `upstream`), never an error's text. The server's own
  errors pass through as their status.
- Its own rate limit: about 600 requests a minute per IP (a sync round
  lists folders one by one), timeout 60 s until the server answers
  (`PUT` 5 min).

CalDAV / CardDAV (since 2026-10-31): Calendar, Contacts and To-Do sync
with the user's own CalDAV / CardDAV server (Nextcloud, Radicale,
Baïkal, mailbox.org, Fastmail, iCloud) goes through the same `/dav`,
also only when the user turns it on. It adds the method `REPORT`
(sync-collection, calendar-multiget, addressbook-multiget; body capped
at 64 KB like `PROPFIND`) and the request headers `Prefer` and `Brief`.
This data is **not** end-to-end encrypted: events, contacts and tasks
pass through in plain form, and like everything else here they are
never logged or stored.

Tests: `tests/dav-relay.test.js`.

## Rules it enforces

- Only pages listed in `ALLOWED_ORIGINS` get an answer (CORS). The
  orOS on the person's own computer (`LOCAL_ORIGINS` =
  `http://localhost:47800`: installed orOS, Portable, USB) gets one on
  `/v1` only for the ops in `LOCAL_OPS` (`relay/core.js`): `ext` with
  `p` `ebank` or `paypal`, Budget's bank reads; anything else from it
  is refused with `origin`, and it also has the gate routes. This
  stops other websites from using it through a visitor's browser; it
  does not stop a script that fakes the header, which is why the
  rest matters.
- Only ports 993 (IMAP over TLS) and 143 (with STARTTLS required).
  Never plain text.
- Only public host names: no IP literals, no `localhost`, `.local`,
  `.internal`, `.lan`, `.home`.
- Request body ≤ 64 KB, folder names without line breaks, UID lists
  bounded, 60 requests per minute per client IP (best effort).
- Credentials travel inside the HTTPS request, are used for the one
  login and are never stored or logged. The Worker sees them in memory
  while the request runs: it must be YOUR Worker.

## Deploy (Cloudflare, free plan)

Either way, the result is an address like
`https://oros-mail-relay.<your-subdomain>.workers.dev`, which goes into
Mail → Settings → Relay address (it syncs to your other devices).

**From GitHub (no command line):** Cloudflare dashboard → Workers &
Pages → Create → Import a repository → pick `koulaxizis/oros`, set
the root directory to `relay`, deploy. Every push to `main` that
changes `relay/` redeploys it.

**From a terminal:**

```sh
cd relay
npx wrangler login
npx wrangler deploy
```

To allow another page (for example a test copy of orOS), edit
`ALLOWED_ORIGINS` in `wrangler.toml` (comma-separated) and deploy
again.

## Local test

```sh
cd relay
npx wrangler dev        # http://127.0.0.1:8787
```

Add `http://localhost:<port>` of your local orOS to `ALLOWED_ORIGINS`
first. Mail accepts `http://127.0.0.1:…` and `http://localhost:…` as a
relay address for this purpose only.

## Maps: live bus arrivals in Athens (op `oasa`)

`POST /v1 { op: "oasa", act, p1 }` with `act` one of `getStopArrivals`,
`getRoutesForStop`, `getStopNameAndXY`, `getBusLocation` and `p1` an
OASA stop code, or for `getBusLocation` an OASA route code (where the
buses of that route are now; Maps transit T6) (`^\d{1,10}$`). The relay builds `https://telematics.oasa.gr/api/?act=<act>&p1=<p1>`
itself, GETs it without cookies and without following redirects
(a 3xx is an error), with an 8 s timeout, reads at most 64 KB and
returns the parsed JSON (`null` when no bus is coming). Errors are
fixed codes: `upstream`, `timeout`, `too-big`, `bad-request`; the
upstream text is never passed on and nothing is logged. Answers sit
in `caches.default` for 15 s per URL. OASA answers requests from
Greece only, so this works when the request reaches Cloudflare's
Athens location (a US location times out; checked 2026-10-17). Code:
`oasa.js`; tests: `tests/oasa-relay.test.js`.

## Maps: offline map packs (`/pm/`)

`GET|HEAD /pm/<YYYYMMDD>.pmtiles` with `Range: bytes=<a>-<b>` (and its
`OPTIONS` preflight, which allows `Range`). Maps (`maps/offline.js`) cuts
an offline pack out of the newest Protomaps daily build with range
requests, and `build.protomaps.com` answers them without
`Access-Control-Allow-Origin` and refuses the preflight (laptop test
2026-12-22, MAPS-CORS). The relay builds
`https://build.protomaps.com/<YYYYMMDD>.pmtiles` itself (the date is
`^20\d{6}$`, nothing else from the client), sends one closed range of at
most 16 MB without cookies, follows no redirect, and streams the bytes
back as `application/octet-stream` with `Content-Range`; a 206 must start
at the asked byte, a 200 (range ignored) is passed only for a range from
byte 0 and cut at the asked length, a gone build is 404, other trouble 502. Only
`ALLOWED_ORIGINS` and `LOCAL_ORIGINS`; 300 ranges a minute per IP (per
isolate) and the edge limiter `RL_PM`. Nothing is stored or logged. The
orOS on the person's own computer asks its launcher's
`/__oros/maptiles` first (oros-portable `launcher/maptiles.go`).
`pm.js`; tests: `tests/pm-relay.test.js`.
