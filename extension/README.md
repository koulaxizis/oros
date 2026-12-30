# orOS browser add-on

One add-on for Chrome, Edge, Brave and Firefox (Manifest V3, plain JS,
no build step). Version 2 ("orOS", formerly "Send to orOS") adds
Passwords: fill logins, 2FA codes, cards, identities and addresses
from your orOS vault (Bible PW-AF1).

- **Toolbar button / Ctrl+Shift+L:** the add-on window. Passwords for
  this site, cards and addresses, and "Save this page to orOS".
- **Alt+Shift+O:** save the current page to Bookmarks.
- **Right-click a page or a link:** "Save page / link to orOS".
- **Right-click selected text:** "Ask the orOS Assistant about …": orOS
  opens its Assistant with the text in the message box (nothing is sent
  until you press Send there).
- **Address bar:** `oros` + space + words → orOS menu search with those words.
- **Options:** the orOS address (default `https://useoros.online/`;
  `https://` anywhere, `http://` only for localhost), the Passwords
  lock time (1, 5, 15, 30 or 60 minutes), "Forget it" for a remembered
  master password and "Forget the vault copy".

How it talks to orOS: `/?share-url=…&share-title=…` (Bookmarks add
dialog, see `shareFromHref` in `shell.js`), `/?search=…`
(`searchFromLaunchParam`) and `/#quick-ask=…` (the Assistant,
`quickmenu.js`; the text is in the fragment, so it never reaches a
server). The same URLs serve the bookmarklet and
Android's Share → orOS.

## Passwords

- **The copy.** When an orOS tab is open, the add-on reads the
  `oros-passwords-vault` slice from it (the same ciphertext orOS
  syncs) and keeps it in `storage.local`, merged, never replaced
  (`pmvault.js`). It needs the host permission for the orOS address
  (asked once, "Allow access to orOS"). It is read again on every
  finished load of an orOS tab, on switching to one, every 10 minutes
  (alarm `pm-refresh`) from the orOS tabs that are open, and when the
  popup opens. When the popup finds the copy over an hour old (or no
  copy) and no orOS tab is open, or on "Update", `background.js`
  `updateViaTab` opens orOS in a background tab, waits for its sync
  round (the shell's sync dot: `synced` / `err`; `off` or `locked`
  ends it after 4 s; at most 60 s), reads the slice and closes the
  tab. The add-on still holds no cloud token and runs no sync of its
  own.
- **After an SOS.** With the slice it also reads `oros-erased`, which
  orOS leaves after an SOS (or after a device obeys one). A copy taken
  before that moment is removed with its key (`pmvault.js`
  `obeyErased`) before anything is read again, so the old vault never
  merges back. The person does not have to press "Remove the vault
  copy" any more, as long as an orOS tab opens in this browser.
- **Unlock.** The master password opens the vault key with the same
  code as orOS (`pm/` is a byte-for-byte copy of `passwords/pmcrypto.js`,
  `pmcore.js`, `pmkinds.js` and hash-wasm's Argon2id; run
  `node .github/scripts/ext-pm.js` after changing them, the tests check
  it). Only the 32-byte key is kept, in `storage.session` (memory,
  gone when the browser closes), with a lock time that every use moves
  forward. The master password is never stored.
- **Remember on this device (opt-in, 2.1.0).** A box under the master
  password, off by default, with a warning. When it is ticked the vault
  key is also kept in `storage.local` (`pmRemember`), encrypted with
  AES-256-GCM (the kid as associated data) under a device key that
  WebCrypto made non-extractable and that lives in the add-on's own
  IndexedDB (`oros-addon` / `keys`). With no key in session memory the
  popup opens from it (the lock time still applies to the session key).
  Lock, unlocking without the box, "Forget it" in the options and
  "Forget the vault copy" remove both; a record that no longer opens is
  dropped. It protects against a copy of the add-on's storage, not
  against someone who uses this browser profile.
- **Fill.** Only on a click in the add-on window, in the top frame of
  the tab (the toolbar click grants `activeTab` for it), only if the page is still on the origin it was opened
  for, and only entries whose site fits (`pmfill.js` `fits`: the same
  host or a sub-domain of it, https entries never on http, IP addresses
  need the same port, no look-alikes). The page receives only the
  chosen entry's values: never a card PIN, never document numbers,
  never notes. A card whose number sits in a payment frame of another
  site (Stripe, a bank): the popup names that site, and only after
  "Fill in the payment frame" and the browser's own permission prompt
  for it fills the card in those frames (`framesInPage`, second pass
  with `allFrames`, each frame re-checks that its origin was confirmed).
  A login fills fields inside open shadow roots too, and when the top
  frame has none (PW-AF8, 2.4.0) it looks in the page's frames
  (`framesInPage(true)`): only frames the login fits or that are on the
  page's own site (`loginFrames`, `siteOf`; never across a shared host
  such as github.io or co.uk) get it; a frame of the page's own origin
  is filled at once, another one only after "Fill in the frame" and the
  browser's own permission prompt for it.
- **See and copy (PW-AF8, 2.4.0).** `⋯` on a login shows its user name,
  the password behind `Show` and the current 2FA code, each with
  `Copy` (textContent only, never logged). When Fill finds no fields
  the details open by themselves. A copied password or code is emptied
  from the clipboard 30 s later: the popup sends `pm-clip` (no text),
  `background.js` sets alarm `pm-clip` and then writes an empty
  clipboard (Chromium: the service worker's `navigator.clipboard` where
  it has one, else the offscreen page `clip.html`; Firefox: its
  background page). Lock clears it at once (`pm-clip-clear`). It
  clears even if something else was copied since, because the add-on
  cannot read the clipboard. A user name is a plain copy.
- **Save a login (PW-AF3).** "Save the login from this page" (a click)
  reads the typed password and user name from the top frame of that
  tab (`pmfill.js` `readLogin`: a new-password field first; current,
  new, confirm → the new one), shows "Send the login for … to
  Passwords in orOS?" and on a yes hands it to `background.js`, which
  focuses an orOS tab (or opens one) and posts it from the add-on's
  isolated world into that page; the orOS shell answers
  `oros-pw-saved`. orOS shows it in the Passwords editor and stores it
  only when the person presses Save there. Nothing is kept here.
- **Suggestions inside forms (PW-AF7, 2.3.0):** with `https://*/*`
  allowed (one click on `Allow` in the popup, or in the options) and
  the option on (default), `background.js` registers `inline.js`
  (`scripting.registerContentScripts`, id `oros-inline`, https, top
  frame only; also injected into tabs already open). A trusted click,
  Tab or ArrowDown into a login, card or address field (`classify`)
  sends `ii-open`; the answer is only show / token / row count. The
  list is `inline.html` (+ `inline-menu.js`, `inline.css`, the only
  web-accessible files) in a closed shadow root on the top layer; it
  asks `ii-list` with the token and shows names with textContent. A
  pick (`ii-fill`) fills the top frame with `fillInPage` only after
  `inline.js` confirms the list was on screen for 500 ms, unfaded and
  on top (`ii-check`), and, where the browser has it, an
  IntersectionObserver v2 says nothing covers it. Locked: `Unlock`
  opens the popup (`action.openPopup`), else a hint. Never on the orOS
  address; tokens in `storage.session`, 10 minutes.
- **Sign-ups (PW-AF9, 2.6.0):** with the suggestions on, `inline.js`
  `classify` gives `new` for a password field with `new-password`, with
  new / confirm / repeat words (EN/EL/DE), the second and later of three
  password fields, either of two, or the only one in a form whose
  buttons and headings say sign up / register and not sign in. Its list
  (`inline.html`) has one row, "Use a strong password", with the
  password `background.js` made (`OrosFill.strong`: `pm/pwcore.js`, a
  byte copy of orOS's generator, 20 characters, the field's
  maxlength/minlength, no look-alikes) and `↻` (`ii-regen`); a pick
  passes the same on-screen check as a fill, then `background.js` sends
  it to `inline.js` (`ii-put`), which puts it in that field and the
  form's other `new` password fields, never a current password. When
  such a form is sent (submit, a click on one of its buttons, Enter),
  `inline.js` sends `ii-signup {user, pw}` (`signupLogin`); the login is
  kept in `storage.session` `iiSave` for that tab, 10 minutes. On that
  page and the next ones of the same site (`OrosFill.siteOf`, https, at
  most 3 times) `ii-pending` shows "Save the login for … in orOS
  Passwords?" at the top right (same frame, token kind `save`); `Save`
  (on-screen check) hands it to orOS like PW-AF3 (`deliverSave`),
  `Not now` drops it. Not offered when the unlocked vault already has
  that site, user name and password. The popup's "Save the login from
  this page" uses it when the form is gone (`pm-pending`).
- **Not yet:** passkeys, closed shadow roots, frames inside frames.

Permissions: `activeTab` and `scripting` (fill the tab you clicked
on, only then), `storage`, `alarms` (the lock time, the 10-minute
re-read, the clipboard clear), `contextMenus`, `clipboardWrite` and
`offscreen` (Chromium only; empty the clipboard 30 s after a password
was copied),
host access to `https://useoros.online/*` (read the vault copy);
optional, asked when needed: other https sites (all of them for the
suggestions inside forms), `localhost`.
The only content script is `inline.js` (above), registered at run time
once all https sites are allowed. One network request of its own: once a day
(alarm `addon-check`) `background.js` reads `extension/manifest.json`
from the orOS address (`fetch`, no cookies); a newer version
(`OrosExt.newerVersion`) is kept as `addonNew` in `storage.local`,
shows "↑" on the toolbar button and "Version … is out. Download" in the
popup (link to useoros.online/download/#addon). A zip install cannot
replace itself.

## Install

Until the store listings exist, the zips from the GitHub release
`browser-addon`, built by `.github/workflows/addon.yml` from `main`, are
the download; the download page links to both:
`oros-addon.zip` (Chrome, Edge, Brave: this folder as it is) and
`oros-addon-firefox.zip` (Firefox). This folder's `manifest.json` has
only `background.service_worker`, because Chromium warns
"'background.scripts' requires manifest version of 2 or lower" when
both are there; `node .github/scripts/ext-firefox.js OUT_DIR` writes the
Firefox form, with `background.scripts` read from the `importScripts`
line of `background.js`.

- Chrome/Edge/Brave: unzip into a folder you keep, `chrome://extensions`
  (`edge://extensions`, `brave://extensions`) → Developer mode → Load
  unpacked → that folder. To update: unzip the new zip over it and press
  the reload arrow. The popup shows the installed version at the bottom;
  the "is out" notice names only the version of the zip on the download
  page (the GitHub release title, ADDON-REL).
- Firefox: `about:debugging#/runtime/this-firefox` → Load Temporary
  Add-on → `manifest.json` from the unzipped `oros-addon-firefox.zip` (it stays until
  Firefox closes; a permanent install needs the signed version from
  addons.mozilla.org).

## Package for the stores

    zip -qr -X ../oros-addon.zip . -x README.md
    node ../.github/scripts/ext-firefox.js /tmp/oros-firefox
    (cd /tmp/oros-firefox && zip -qr -X ../oros-addon-firefox.zip . -x README.md)

`oros-addon.zip` goes to the Chrome and Edge stores,
`oros-addon-firefox.zip` to addons.mozilla.org. Raise `version` in
`manifest.json` for every upload.

- Chrome Web Store: developer account (one-time US$5), upload the zip,
  privacy: "does not collect or use data", privacy policy URL
  `https://useoros.online/extension/PRIVACY.md`.
- Microsoft Edge Add-ons (Partner Center, free): `oros-addon.zip`.
- Firefox (addons.mozilla.org, free): `oros-addon-firefox.zip`; the
  Gecko id is `send-to-oros@useoros.online` and never changes.

Safari is out of scope (needs Xcode and a paid Apple account).

Tests: `tests/extension.test.js` (core helpers, manifest, locales) and
`tests/extension-pm.test.js` (vault copy, unlock, site matching, fill
payload).
