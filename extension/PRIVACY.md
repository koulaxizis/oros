# orOS add-on: privacy

The orOS add-on does not collect, sell or send any personal data and
has no analytics. Its only network requests of its own: once a day it
reads `extension/manifest.json` from your orOS address (by default
useoros.online) to see whether a newer add-on is out; only when there
is one, it also reads the title of the GitHub release the download page
takes the zip from (api.github.com, no cookies), so it names only a
version you can download. Then it shows "↑" on its button and a
download link in its window. Nothing about you is sent with them.

- When you press "Save this page to orOS", use its shortcut or its
  right-click menu, it reads the address and title of that one page (or
  the address of the link you clicked) and opens orOS in a new tab with
  them in the address. Nothing is saved until you press Save in orOS.
- When you right-click selected text and choose "Ask the orOS
  Assistant", it opens orOS with that text after the `#` of the
  address, a part browsers never send to any server. orOS puts it in
  its Assistant's message box; nothing is sent until you press Send.
- Passwords: it keeps in your browser a copy of your orOS Passwords
  vault, read from an orOS tab you have open. When the copy is over an
  hour old and no orOS tab is open, it opens orOS in a background tab
  for one sync (orOS talks to your own cloud as on any visit) and
  closes it. The copy is encrypted exactly as orOS keeps it; without
  your master password nobody can read it. When you unlock, only the
  key that opens the vault is kept, in the browser's memory, until the
  lock time ends or the browser closes. Only if you tick "Remember on
  this device" is that key also kept on this device, encrypted with a
  key that cannot be copied out of this browser, until you press Lock;
  then anyone who uses this browser can fill your passwords. Your
  master password is never stored.
- It fills a page only when you choose an entry in its window, and
  only with that entry. When a card number sits in a payment frame of
  another site, or a login form in a frame of another address of the
  same site, it names that address and asks the browser for access to
  it first.
- When you copy a password or a 2FA code from its window, it empties
  your clipboard 30 seconds later (or at once when you press Lock). It
  cannot read your clipboard, so it empties it even if you copied
  something else in between. It never keeps or sends what you copied.
- Suggestions inside forms (on once you allow the add-on on all sites;
  off in its options): a small script of the add-on runs on https
  pages. It only notices when you click into a login, card or address
  field, and then shows the add-on's own list under it, which the page
  cannot read. It reads nothing else from the page and sends nothing
  anywhere; it fills only the entry you pick. Apart from that, it never reads the pages you visit, except when you press
  "Save the login from this page": then it reads the name and password
  you typed on that page, asks you, and hands them to Passwords in your
  orOS tab, where they are saved only when you press Save.
- Signing up (with the suggestions inside forms on): in a sign-up or
  new-password field it offers a strong password, made in the add-on
  on your computer and shown only in its own list. When you send such a
  form, it keeps the user name and new password you sent in the
  browser's memory (never on disk) for at most 10 minutes, only to ask
  "Save the login … in orOS Passwords?" on that site; `Save` hands it
  to Passwords in your orOS tab (saved only when you press Save there),
  `Not now`, closing the tab or the 10 minutes forget it.
- It stores its settings in your browser: the orOS address, the
  Passwords lock time and, if you chose it, the remembered key. "Forget the vault copy" in its options removes
  the copy.

orOS itself keeps your data on your device; its optional sync is
encrypted on your device before it leaves it.
