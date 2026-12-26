// ============================================================
// orOS Passwords — the vault tab (PmApp, v2.0.0)
// UI for the encrypted vault. The design (threat model, crypto,
// what is stored, what syncs) is in OROS_BIBLE.md, Part IV,
// PASSWORDS v2; the crypto is pmcrypto.js, the entries pmcore.js,
// KeePass files kdbx.js.
// Rules kept here:
//   - plaintext lives in this page's memory only while unlocked;
//     localStorage holds the encrypted slice only
//   - nothing secret is logged, put in a URL, a notification or a
//     toast; every string is set with textContent
//   - copies clear the clipboard after 30 s; Lock wipes the state
// Sections:
//   1. Strings + helpers
//   2. State, storage, sync slice
//   3. Write queue: absorb, merge blob, save
//   4. Lock, auto-lock, clipboard
//   5. Screens: create, locked, recovery
//   6. Open vault: toolbar, filters, list
//   7. Entry view (TOTP countdown)
//   8. Entry editor (generator, QR scan)
//   9. Menu: import, export, password, recovery key, settings
//  10. Dialog + file helpers
//  11. Boot
// ============================================================
(function () {
  "use strict";

  var VAULT_KEY = "oros-passwords-vault";
  var CLIP_MS = 30000;
  var MIN_MASTER = 12;
  var PV = window.PmVault, PC = window.PmCore, P = window.PwCore, PK = window.PmKinds, PmOtp = window.PmOtpExport;

  // ---------- 1. Strings + helpers ----------
  function appLang() {
    try {
      var l = localStorage.getItem("oros-lang") || (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = window.orosI18n ? window.orosI18n.lang() : appLang();

  var STRINGS = {
    en: {
      "tab": "Vault",
      "create.title": "Create your vault",
      "create.text": "Your passwords are encrypted on this device with a master password before anything is stored or synced. Nobody else can open them, and nobody can reset the master password for you.",
      "create.pw": "Master password", "create.pw2": "Type it again",
      "create.hint": "At least {n} characters. A passphrase of 5–6 random words is a good choice.",
      "create.go": "Create vault", "create.short": "Use at least {n} characters.",
      "create.mismatch": "The two passwords are not the same.",
      "create.weak": "This password is weak. Use a longer one or a passphrase.",
      "create.busy": "Creating the vault…",
      "lock.title": "Vault locked", "lock.text": "Type your master password to open your passwords.",
      "lock.go": "Unlock", "lock.busy": "Opening…", "lock.wrong": "Wrong master password.",
      "lock.useRk": "Forgot it? Use the recovery key",
      "lock.noWasm": "This browser cannot run the key derivation this vault uses (WebAssembly is missing).",
      "lock.fail": "The vault could not be opened.",
      "lock.newer": "This vault was made by a newer version of orOS. Update orOS to open it.",
      "rk.title": "Open with the recovery key", "rk.key": "Recovery key",
      "rk.newPw": "New master password", "rk.go": "Open and set the new password",
      "rk.wrong": "This recovery key does not open the vault.",
      "rk.none": "This vault has no recovery key.",
      "rk.show.title": "Your recovery key",
      "rk.show.text": "If you forget the master password, this key is the only way back into your vault. Write it down or save it somewhere safe, away from this device. It is shown only now.",
      "rk.show.ok": "I saved my recovery key", "rk.show.save": "Save as a file", "rk.show.copy": "Copy",
      "rk.file": "orOS Passwords recovery key\n\n{key}\n\nKeep this file somewhere safe, away from the device. With it anyone can set a new master password for your vault.\n",
      "open.search": "Search", "open.new": "New", "open.menu": "More", "open.lock": "Lock",
      "f.all": "All", "f.fav": "Favourites", "f.totp": "2FA codes", "f.weak": "Weak", "f.reused": "Reused",
      "f.tag": "Tag", "f.anyTag": "Every tag",
      "list.empty": "Your vault is empty. Press New to add a password, or import one from another manager in More.",
      "list.none": "Nothing matches.", "list.count1": "1 entry", "list.count": "{n} entries",
      "badge.totp": "2FA", "badge.weak": "Weak", "badge.reused": "Reused",
      "other.text": "There is a second vault, made on another device before the two synced. Open it with its own master password to move its entries into this one, or delete it.",
      "other.merge": "Move its entries here", "other.delete": "Delete it",
      "other.pw": "Master password of the other vault", "other.done": "{n} entries moved into this vault.",
      "other.confirm": "Delete the other vault and everything in it, on every device? This cannot be undone.",
      "v.back": "Back", "v.edit": "Edit", "v.delete": "Delete", "v.user": "Username", "v.pw": "Password",
      "v.totp": "Two-factor code", "v.urls": "Websites", "v.notes": "Notes", "v.fields": "More fields",
      "v.tags": "Tags", "v.hist": "Password history", "v.modified": "Changed {d}", "v.created": "Created {d}",
      "v.open": "Open", "v.copy": "Copy", "v.show": "Show", "v.hide": "Hide", "v.left": "{n} s",
      "v.badOtp": "The two-factor secret cannot be read.",
      "v.delConfirm": "Delete “{t}”? It is removed on every device.",
      "v.deleted": "Deleted", "v.undo": "Undo", "v.untitled": "(no title)",
      "e.title": "Title", "e.user": "Username or e-mail", "e.pw": "Password", "e.urls": "Websites (one per line)",
      "e.totp": "Two-factor secret or otpauth:// link", "e.scan": "Scan QR", "e.notes": "Notes",
      "e.tags": "Tags (separated by commas)", "e.fields": "More fields", "e.addField": "Add a field",
      "e.fName": "Name", "e.fValue": "Value", "e.fHidden": "Hidden", "e.fRemove": "Remove field",
      "e.fav": "Favourite", "e.save": "Save", "e.cancel": "Cancel", "e.new": "New entry", "e.editing": "Edit entry",
      "e.gen": "Generate", "e.genPw": "Password", "e.genPh": "Passphrase",
      "e.genHint": "Uses the options of the Password and Passphrase tabs.",
      "e.empty": "Give it at least a title, a username or a password.",
      "e.badOtp": "This is not a valid two-factor secret.", "e.hotp": "Counter-based (HOTP) codes are not supported.",
      "e.discard": "Discard your changes?", "e.saved": "Saved",
      "scan.title": "Scan a two-factor QR code", "scan.camera": "Use the camera", "scan.stop": "Stop the camera",
      "scan.file": "Choose a picture", "scan.aim": "Point the camera at the QR code.",
      "scan.none": "No QR code found.", "scan.notOtp": "This QR code is not a two-factor code.",
      "scan.denied": "The camera is not available.", "scan.found": "Two-factor code read.",
      "m.import": "Import", "m.export": "Export", "m.changePw": "Change master password",
      "m.newRk": "New recovery key", "m.settings": "Lock settings", "m.delete": "Delete vault", "m.lock": "Lock now",
      "m.autofill": "Autofill on this phone",
      "af.title": "Autofill on this phone",
      "af.text": "Fill logins, 2FA codes, cards and addresses in other apps and in your browser on this phone. orOS gives the orOS app a copy sealed with a key that only this phone has; your fingerprint, face or screen lock opens it for each fill. Tax numbers, IBANs, ID card and passport numbers are filled only when you choose them yourself; card PINs and notes are not in it. The copy is renewed each time you unlock or change Passwords here.",
      "af.pass": "orOS Passwords fills on this phone. The orOS app hands it the sealed copy, so both stay up to date.",
      "af.pass.yes": "orOS Passwords is this phone's autofill service.",
      "af.pass.no": "Choose orOS Passwords as the autofill service in Android's settings.",
      "af.on": "Use autofill on this phone",
      "af.svc.yes": "orOS is this phone's autofill service.",
      "af.svc.no": "Choose orOS as the autofill service in Android's settings.",
      "af.svc.go": "Open Android settings",
      "af.at": "Phone copy updated {d}",
      "af.never": "No copy on the phone yet.",
      "af.wait": "Preparing this phone's keys…",
      "af.apps": "Apps: add androidapp://<package name> as a site of a login, or pick the login once from the app.",
      "af.err": "Autofill on this phone failed: {e}",
      "af.offDone": "Autofill is off: the phone's copy and keys were removed.",
      "m.bio": "Fingerprint unlock",
      "bio.title": "Unlock with fingerprint or face",
      "bio.text": "Open Passwords on this phone with your fingerprint or face instead of typing the master password. The master password stays the key to your vault: it still works here and on your other devices. This phone keeps a copy of the vault key, locked with a key inside Android that only your fingerprint or face opens; the copy never leaves this phone and never syncs. orOS asks for the master password every 14 days and once after it changes, so you keep remembering it.",
      "bio.on": "Turn on for this phone",
      "bio.pw": "Master password",
      "bio.pwHint": "Type it, then press Turn on and touch the sensor or look at the phone.",
      "bio.off": "Turn off",
      "bio.isOn": "On for this phone since {d}",
      "bio.doneOn": "Fingerprint unlock is on for this phone.",
      "bio.doneOff": "Fingerprint unlock is off: the copy on this phone was removed.",
      "bio.wait": "Asking the phone…",
      "bio.update": "The orOS app on this phone does not answer yet. Update it (Koulaxizis Apps or the APK from the orOS site), open it again and try once more.",
      "bio.can.none": "Add a fingerprint or face in Android's settings first.",
      "bio.can.no-hw": "This phone has no fingerprint or face unlock that Android counts as strong.",
      "bio.can.no-lock": "Set a screen lock on this phone first.",
      "bio.can.old": "This needs Android 9 or newer.",
      "bio.unlock": "Unlock with fingerprint or face",
      "bio.days": "Type your master password: orOS asks for it every 14 days, so you keep remembering it. Then your fingerprint works again.",
      "bio.changed": "The master password changed: type it once here, then your fingerprint works again.",
      "bio.err.lockout": "Too many tries. Use your master password, or try again later.",
      "bio.err.invalidated": "A new fingerprint or face was added to this phone, so fingerprint unlock was turned off. Turn it on again in More.",
      "bio.err.none": "This phone no longer has its copy, so fingerprint unlock was turned off. Turn it on again in More.",
      "bio.err.timeout": "The phone did not answer. Try again.",
      "bio.err.failed": "Fingerprint unlock did not work. Use your master password.",
      "save.new": "New login from {site}. Check it and press Save to keep it.",
      "save.update": "New password from {site}. Press Save to keep it; the old one stays in the history.",
      "save.same": "The login for {site} is already saved.",
      "save.unlock": "A login from {site} is waiting. Unlock to save it.",
      "imp.title": "Import passwords", "imp.text": "Bring your passwords and two-factor codes from another app. Entries already in your vault are skipped.",
      "imp.sources": "Choose the export file of Bitwarden, KeePass (.kdbx or XML), 1Password (.1pux or CSV), Proton Pass, LastPass, Dashlane, NordPass, Keeper, RoboForm, Zoho Vault, Enpass, Apple Passwords, Chrome, Edge, Firefox or KeePassXC, or a backup of Aegis or 2FAS. KeePass files, and Bitwarden, Aegis and 2FAS files with a password, open with their password; other files must not be encrypted.",
      "imp.filePw": "Password of the export file",
      "imp.ga": "Google Authenticator",
      "imp.gaHint": "In Google Authenticator use Transfer accounts, then Export accounts. Choose a screenshot of each QR code, scan it with the camera, or paste its otpauth-migration:// link. Add the QR codes one after another, then import.",
      "imp.link": "Link of the QR code, or the text of an export file", "imp.read": "Read",
      "err.zero": "The file arrived empty (0 bytes), so this device's file picker did not hand it over. Copy the file to Downloads and choose it from there, or open it in a text app, copy all of it and paste it into \u201cLink of the QR code, or the text of an export file\u201d below.",
      "imp.from": "Read from {s}.", "imp.src.csv": "a CSV file", "imp.src.otp": "a two-factor link",
      "imp.src.list": "a list of two-factor links",
      "imp.otpApps": "Two-factor apps: a backup or export of Aegis, 2FAS, Proton Authenticator, Ente Auth, Bitwarden Authenticator, andOTP, FreeOTP+, Stratum (Authenticator Pro) or LastPass Authenticator, with or without its password, or a .txt file of otpauth:// links. Google Authenticator: the QR codes below. Microsoft Authenticator and Authy have no export: see Help, \u201cMoving codes from Microsoft Authenticator or Authy\u201d.",
      "imp.found": "Found: {list}.",
      "imp.k.login": "{n} logins", "imp.k.note": "{n} notes", "imp.k.card": "{n} cards", "imp.k.identity": "{n} identities",
      "imp.k.alias": "{n} aliases", "imp.k.other": "{n} other items", "imp.k.code": "{n} two-factor codes",
      "imp.k1.login": "1 login", "imp.k1.note": "1 note", "imp.k1.card": "1 card", "imp.k1.identity": "1 identity",
      "imp.k1.alias": "1 alias", "imp.k1.other": "1 other item", "imp.k1.code": "1 two-factor code",
      "imp.codes": "Two-factor codes: {a} go to entries you already have (same site and account), {c} become entries of their own.",
      "imp.unsupported": "{u} codes are left out: only time-based codes (TOTP) with SHA-1, SHA-256 or SHA-512 are supported.",
      "imp.trash": "{r} items in the trash or the archive are left out.",
      "imp.batch": "QR code {i} of {n} read. Add the next one, or import now.",
      "imp.deleteQr": "Delete the pictures of the QR codes now: anyone who has them can make your codes.",
      "imp.pick": "Choose file", "imp.kdbxPw": "Password of the KeePass file", "imp.keyFile": "Key file (if it has one)",
      "imp.keyPick": "Choose key file", "imp.keyNone": "No key file", "imp.open": "Open",
      "imp.reading": "Reading the file…",
      "imp.summary": "{n} new entries. {d} already in the vault. {s} empty or unreadable.",
      "imp.attach": "{a} attachments are not imported (orOS keeps no files in the vault).",
      "imp.recycle": "{r} entries in the recycle bin are left out.",
      "imp.go": "Import {n}", "imp.done": "{n} entries imported.",
      "imp.delete": "The file you imported is not encrypted. Delete it now.",
      "err.json": "This file is not valid JSON.", "err.format": "This file is not a known export.",
      "err.encrypted": "This Bitwarden export opens only in its own Bitwarden account. Export again as “.json (Encrypted)” with the type “Password protected”, or as “.json”, then import it.",
      "err.wrongPw": "Wrong password.",
      "err.empty": "The file has no entries.", "err.notKdbx": "This is not a KeePass database.",
      "err.kdbxVersion": "This KeePass version is not supported (KDBX 3.1 and 4 are).",
      "err.wrongKey": "Wrong password or key file.", "err.twofish": "Twofish encryption is not supported. Change it to AES or ChaCha20 in KeePass, then import again.",
      "err.kdfParams": "The key derivation settings of this file are not supported.",
      "err.badFile": "The file is damaged.", "err.noKey": "Type the password or choose the key file.",
      "err.storage": "Could not save: the device storage is full. Nothing has been lost yet; free some space.",
      "err.generic": "Something went wrong.",
      "err.encProton": "This Proton Pass export is encrypted (PGP). Export again from Proton Pass without encryption, import that file, then delete it.",
      "err.encAegis": "This Aegis backup is encrypted. Export again from Aegis with encryption turned off, import that file, then delete it.",
      "err.enc2fas": "This 2FAS backup has a password. Export again from 2FAS without a password, import that file, then delete it.",
      "err.encDashlane": "This Dashlane file (.dash) is encrypted. Export from Dashlane as CSV, import the ZIP, then delete it.",
      "err.toobig": "This file is too large.",
      "err.noMemory": "This device could not give the file's key derivation the memory it needs. Open the file on a computer, or export again without a password, import that file, then delete it.",
      "exp.title": "Export passwords", "exp.kdbx": "KeePass (.kdbx 4, encrypted) — recommended",
      "exp.bw": "Bitwarden (.json, NOT encrypted)",
      "exp.kdbxPw": "Password for the file", "exp.kdbxHint": "KeePass and KeePassXC open the file with this password. It can be your master password or a new one.",
      "exp.warn": "The Bitwarden file holds every password as plain text. Anyone who gets the file can read them all. Import it right away and then delete it.",
      "exp.ack": "I understand the file is not encrypted",
      "exp.master": "Your master password", "exp.go": "Export", "exp.busy": "Encrypting…",
      "exp.done": "Exported {n} entries.",
      "cpw.title": "Change master password", "cpw.cur": "Current master password", "cpw.new": "New master password",
      "cpw.again": "Type it again", "cpw.go": "Change", "cpw.done": "Master password changed.",
      "cpw.note": "Older cloud backups of your data still open with the old password.",
      "nrk.title": "New recovery key", "nrk.text": "Your old recovery key will stop working.",
      "set.title": "Lock settings", "set.after": "Lock after this long without use",
      "set.min": "{n} min", "set.hide": "Lock as soon as you leave the app or switch tabs",
      "set.clip": "Copied passwords and codes are cleared from the clipboard after 30 seconds.",
      "set.due": "Expiry reminders in Calendar and Today",
      "set.dueHint": "This device only. Passwords then keeps a list next to the vault of what expires and when (\"Passport\", \"Payment card\" and the date, never a title or a number), so Calendar and Today can show it. It is not encrypted and never leaves this device; the Assistant and Claude never read it. Turning it off deletes the list.",
      "set.dueOn": "Calendar and Today now show the expiry dates.",
      "f.exp": "Expiring",
      "ph.title": "Photos",
      "ph.hint": "Front, back or a scan. Each photo is encrypted on this device with its own key, which only this entry holds; the file goes to Files (Passwords › Photos) and travels with your files, unreadable without the vault. Location and camera details are removed.",
      "ph.add": "Add a photo",
      "ph.remove": "Remove",
      "ph.alt": "Photo of the document",
      "ph.missing": "Not on this device yet: it arrives with your files.",
      "ph.bad": "This photo could not be opened.",
      "ph.readFail": "This picture could not be read.",
      "ph.writeFail": "The photos could not be saved in Files, so nothing was saved.",
      "ph.show": "Photos ({n})",
      "del.title": "Delete the vault", "del.text": "This deletes every password in the vault, on every device that syncs with this one. Export first if you want to keep them. It cannot be undone.",
      "del.go": "Delete the vault", "del.done": "The vault has been deleted.",
      "c.copied": "Copied. The clipboard clears in 30 seconds.", "c.copiedHidden": "Copied as private: Android shows dots. It clears in 30 seconds.", "c.copiedPlain": "Copied",
      "c.fail": "Could not copy", "c.cleared": "Clipboard cleared",
      "locked.auto": "The vault locked itself.", "locked": "Vault locked",
      "d.cancel": "Cancel", "d.ok": "OK", "d.close": "Close", "d.delete": "Delete",
      "show": "Show", "hide": "Hide", "busy": "Working…",
      "k.login": "Login",
      "k.card": "Payment card",
      "k.identity": "Identity",
      "k.address": "Address",
      "k.otp": "2FA code", "k.otpHint": "A two-factor code with no password stored here (from Aegis, 2FAS, Google Authenticator…)",
      "kf.otp": "2FA codes", "e.issuer": "Service", "e.account": "Account", "e.otpNeeded": "Add the secret or scan the QR code of the service.",
      "tab.entries": "Entries", "tab.codes": "Codes", "tab.label": "Show",
      "cd.empty": "No two-factor codes yet. Add a 2FA code with New, scan a QR code in an entry, or import from Aegis, 2FAS or Google Authenticator.",
      "cd.none": "No code matches.", "cd.next": "Next {code}", "cd.tap": "Tap a code to copy it.",
      "cd.count1": "1 code", "cd.count": "{n} codes",
      "qr.show": "QR code", "qr.title": "QR code of {name}", "qr.warn": "Anyone who sees or photographs this QR code can make your codes for this account. Show it only to move the account to another app, then close it.",
      "qr.go": "Show the QR code", "qr.fail": "The QR code could not be drawn.", "qr.close": "Close",
      "exp.aegis": "Aegis (.json, encrypted) — two-factor codes only", "exp.2fas": "2FAS (.2fas, NOT encrypted) — two-factor codes only",
      "exp.otpPw": "Password for the file", "exp.aegisHint": "Aegis asks for this password when you import the file. 2FAS and other apps that read Aegis files may ask for it too.",
      "exp.warn2fas": "The 2FAS file holds every two-factor secret as plain text. Anyone who gets it can make your codes. Import it right away and then delete it.",
      "exp.noCodes": "There are no two-factor codes to export.", "exp.doneCodes": "Exported {n} two-factor codes.",
      "k.note": "Secure note",
      "k.pick": "New entry",
      "k.pickText": "What do you want to keep?",
      "k.loginHint": "A website or app account",
      "k.cardHint": "Credit, debit or prepaid card",
      "k.identityHint": "Your name, contact details, tax and social security numbers",
      "k.addressHint": "Home, work or delivery address",
      "k.noteHint": "Text that only you can open (recovery codes, combinations)",
      "f.kind": "Type",
      "f.anyKind": "All types",
      "kf.login": "Logins",
      "kf.card": "Cards",
      "kf.identity": "Identities",
      "kf.address": "Addresses",
      "kf.note": "Secure notes",
      "cc.holder": "Cardholder name",
      "cc.num": "Card number",
      "cc.exp": "Expiry date (MM/YY)",
      "cc.cvv": "Security code (CVV)",
      "cc.pin": "PIN",
      "cc.bank": "Bank or issuer",
      "cc.urls": "Bank website",
      "id.honor": "Title (Mr, Ms, Dr)",
      "id.first": "First name",
      "id.middle": "Middle name",
      "id.last": "Last name",
      "id.birth": "Date of birth",
      "id.email": "Email",
      "id.phone": "Phone",
      "id.company": "Company",
      "id.idno": "ID card number",
      "id.idexp": "ID card expiry",
      "id.pass": "Passport number",
      "id.passexp": "Passport expiry",
      "id.lic": "Driving licence number",
      "id.licexp": "Driving licence expiry",
      "id.tax": "Tax number",
      "id.ssn": "Social security number",
      "id.ins": "Insurance number",
      "id.iban": "IBAN",
      "id.secDocs": "Documents",
      "id.secNums": "Numbers",
      "id.secPerson": "Person",
      "ad.name": "Recipient",
      "ad.street": "Street and number",
      "ad.line2": "Address line 2",
      "ad.floor": "Floor or flat",
      "ad.city": "City",
      "ad.zip": "Postal code",
      "ad.region": "Region or state",
      "ad.country": "Country",
      "ad.phone": "Phone",
      "note.text": "Text",
      "st.expired": "Expired",
      "st.soon": "Expires soon",
      "cc.badNum": "This number fails the card check digit. Check it; you can still save it.",
      "cc.badExp": "Write the expiry as MM/YY.",
      "v.copySeq": "Copy in order",
      "v.copyNext": "Next: {what}",
      "v.copiedWhat": "{what} copied.",
      "v.copyAddr": "Copy address",
      "v.copyName": "Copy name",
      "v.convert": "This entry looks like a {kind} from another app. Turn it into one?",
      "v.convertGo": "Convert",
      "v.converted": "Converted.",
      "e.newKind": "New {kind}",
      "e.editKind": "Edit {kind}",
      "e.countryNone": "Choose a country",
      "e.countryOther": "Other (as written)",
      "k.wifi": "Wi-Fi network",
      "k.idcard": "ID card",
      "k.passport": "Passport",
      "k.license": "Driving licence",
      "k.health": "Health insurance card",
      "k.bank": "Bank account",
      "k.member": "Membership card",
      "k.software": "Software licence",
      "k.crypto": "Crypto wallet",
      "k.ssh": "SSH key",
      "k.custom": "Your own type",
      "k.wifiHint": "Network name and password, with a QR code guests can scan",
      "k.idcardHint": "National identity card",
      "k.passportHint": "Passport number, dates and issuing country",
      "k.licenseHint": "Number, categories and expiry",
      "k.healthHint": "Social security number, insurer, European health card",
      "k.bankHint": "IBAN, BIC and account number",
      "k.memberHint": "Loyalty, library or gym card, its barcode shown at the till",
      "k.softwareHint": "Licence key, version and order",
      "k.cryptoHint": "Address and recovery phrase",
      "k.sshHint": "Private and public key, or make a new one",
      "k.customHint": "Name the type and add your own fields",
      "kf.wifi": "Wi-Fi networks",
      "kf.idcard": "ID cards",
      "kf.passport": "Passports",
      "kf.license": "Driving licences",
      "kf.health": "Health cards",
      "kf.bank": "Bank accounts",
      "kf.member": "Membership cards",
      "kf.software": "Software licences",
      "kf.crypto": "Crypto wallets",
      "kf.ssh": "SSH keys",
      "kf.custom": "Your own types",
      "kg.acc": "Accounts",
      "kg.pay": "Money",
      "kg.docs": "Documents",
      "kg.home": "Home",
      "kg.other": "Other",
      "kg.yours": "Your types",
      "wf.ssid": "Network name (SSID)",
      "wf.pw": "Wi-Fi password",
      "wf.sec": "Security",
      "wf.hidden": "Hidden network",
      "wf.sec.WPA": "WPA / WPA2",
      "wf.sec.SAE": "WPA3",
      "wf.sec.WEP": "WEP (old)",
      "wf.sec.nopass": "None (open network)",
      "wf.qr": "QR code to join",
      "wf.qrTitle": "Join {name}",
      "wf.qrWarn": "Whoever scans or photographs this code gets the Wi-Fi password. Close it when your guest is connected.",
      "wf.scan": "Scan a Wi-Fi QR code",
      "wf.notWifi": "This QR code is not a Wi-Fi network.",
      "wf.read": "Wi-Fi network read.",
      "mrz.scan": "Read from the document",
      "mrz.title": "Read the document's code lines",
      "mrz.hint": "Photograph the two or three lines of letters and <<< marks: at the bottom of the passport's photo page, on the back of an ID card. Hold it flat, in good light, without glare. The picture is read on this device and is not kept.",
      "mrz.ask": "Reading needs the text recognition of Files and Scanner & PDF (Greek and English). The first time it downloads the engine once; the picture never leaves this device.",
      "mrz.yes": "Download and continue",
      "mrz.aim": "Fill the picture with the code lines, then press Read.",
      "mrz.snap": "Read",
      "mrz.reading": "Reading… {p} %",
      "mrz.none": "No code lines found. Try closer, sharper and without glare.",
      "mrz.fail": "The picture could not be read.",
      "mrz.offline": "The recognition engine could not be downloaded. Connect to the internet once and try again.",
      "mrz.found": "Details read and checked. Look them over, then save.",
      "mrz.partial": "Details read, but some did not pass their check: those were left out. Look them over, then save.",
      "nf.read": "Read the card with NFC",
      "nf.done": "Card number and expiry read. Add the security code yourself: it is never on the chip.",
      "nf.off": "NFC is off. Turn it on in Android's settings, then try again.",
      "nf.timeout": "No card was read. Try again and hold the card flat on the back of the phone.",
      "nf.unread": "This card could not be read. Some cards do not share their number over NFC: type it instead.",
      "nf.unavailable": "Reading a card needs the orOS app or orOS Passwords on an Android phone with NFC.",
      "v.trashConfirm": "Move “{t}” to the trash? It stays there for {n} days on every device; you can restore it from Menu › Trash.",
      "v.trashed": "Moved to the trash",
      "m.check": "Security check",
      "m.trash": "Trash",
      "tr.title": "Trash",
      "tr.hint": "Deleted entries wait here for {n} days on every device, then they are removed for good. They are left out of search, autofill and exports.",
      "tr.empty": "The trash is empty.",
      "tr.when": "Deleted {d} · removed for good {g}",
      "tr.restore": "Restore",
      "tr.restored": "Restored",
      "tr.now": "Delete now",
      "tr.nowConfirm": "Delete “{t}” for good? This cannot be undone, on any device.",
      "tr.emptyAll": "Empty the trash",
      "tr.emptyConfirm": "Delete all {n} entries in the trash for good? This cannot be undone, on any device.",
      "tr.gone": "Deleted for good",
      "set.hibp": "Check passwords against known data breaches (Have I Been Pwned)",
      "set.hibpHint": "Off by default, this device only. The Security check then asks Have I Been Pwned about each password without sending it: only the first 5 characters of its SHA-1 fingerprint leave the device, and the match is made here.",
      "ck.title": "Security check",
      "ck.none": "Nothing here.",
      "ck.more": "And {n} more.",
      "ck.sum": "{n} things need your attention.",
      "ck.allGood": "All good: nothing needs your attention.",
      "ck.pwned": "Found in data breaches",
      "ck.pwnedOff": "Off. When it is on, each password is looked up in Have I Been Pwned without being sent (only the first 5 characters of its SHA-1 fingerprint leave this device).",
      "ck.turnOn": "Turn on and check",
      "ck.seen": "Seen {n} times in breaches",
      "ck.unchecked": "{n} passwords could not be checked yet.",
      "ck.again": "Check again",
      "ck.reused": "Reused passwords",
      "ck.weak": "Weak passwords",
      "ck.http": "Websites without https",
      "ck.exp": "Expired or expiring soon",
      "ck.pwnedHint": "These passwords are in lists attackers use. Change them first.",
      "ck.reusedHint": "One leak opens every account with the same password. Give each its own.",
      "ck.weakHint": "Easy to guess. Use the generator for a long password or a passphrase.",
      "ck.httpHint": "The sign-in page is not encrypted. Check whether the site works with https:// and change the address.",
      "ck.expHint": "Renew them, then change the expiry date here.",
      "ck.checking": "Checking passwords… {n} of {m}",
      "ck.offline": "Some passwords could not be checked. Connect to the internet and check again.",
      "yes": "Yes",
      "doc.first": "First name",
      "doc.last": "Last name",
      "doc.birth": "Date of birth",
      "doc.issued": "Issue date",
      "doc.exp": "Expiry date",
      "doc.auth": "Issued by",
      "doc.country": "Country",
      "ic.num": "ID card number",
      "pp.num": "Passport number",
      "pp.nat": "Nationality",
      "pp.place": "Place of birth",
      "pp.sex": "Sex",
      "pp.country": "Issuing country",
      "pp.sex.F": "Female (F)",
      "pp.sex.M": "Male (M)",
      "pp.sex.X": "Unspecified (X)",
      "dl.num": "Licence number",
      "dl.cats": "Categories (AM, A, B…)",
      "hc.holder": "Insured person",
      "hc.num": "Social security number",
      "hc.insurer": "Insurer",
      "hc.card": "Card number",
      "bk.holder": "Account holder",
      "bk.bank": "Bank",
      "bk.iban": "IBAN",
      "bk.bic": "BIC / SWIFT",
      "bk.acct": "Account number",
      "bk.phone": "Bank phone",
      "bk.urls": "Bank website",
      "mb.holder": "Member name",
      "mb.num": "Member number",
      "mb.code": "Code on the card",
      "mb.code.": "Automatic",
      "mb.code.qr": "QR code",
      "mb.code.c128": "Barcode (Code 128)",
      "mb.code.ean13": "Barcode (EAN-13)",
      "mb.pin": "PIN",
      "mb.urls": "Website",
      "mb.show": "Show at the till",
      "mb.noCode": "This number cannot be drawn as the chosen code.",
      "mb.bright": "Turn the screen brightness up if the scanner does not read it.",
      "sw.ver": "Version",
      "sw.key": "Licence key",
      "sw.email": "Registered email",
      "sw.order": "Order number",
      "sw.bought": "Purchase date",
      "sw.urls": "Website",
      "cw.net": "Network (Bitcoin, Ethereum…)",
      "cw.addr": "Address",
      "cw.seed": "Recovery phrase",
      "cw.pass": "Wallet password",
      "sh.priv": "Private key",
      "sh.pub": "Public key",
      "sh.fp": "Fingerprint",
      "sh.pass": "Passphrase",
      "sh.gen": "Make a new key (Ed25519)",
      "sh.genDone": "New key made. Save to keep it; give only the public key to servers.",
      "sh.genFail": "This browser cannot make Ed25519 keys.",
      "sh.replace": "Replace the key in this entry with a new one?",
      "cu.type": "Type name (e.g. Library card)",
      "cu.new": "New {type}",
      "cu.newHint": "With the fields of your last {type}",
      "id.split": "Split into documents",
      "id.splitText": "ID card, passport, driving licence and IBAN can each get its own entry with its own dates. The name and birth date are copied; tax, social security and insurance numbers stay here.",
      "id.splitGo": "Move",
      "id.splitDone": "{n} documents now have their own entries.",
      "addon": "To fill in and save logins on websites, install the orOS browser add-on (useoros.online/download)."
    },
    el: {
      "tab": "Κρύπτη",
      "create.title": "Δημιούργησε την κρύπτη σου",
      "create.text": "Οι κωδικοί σου κρυπτογραφούνται σε αυτή τη συσκευή με έναν κύριο κωδικό πριν αποθηκευτεί ή συγχρονιστεί οτιδήποτε. Κανείς άλλος δεν μπορεί να τους ανοίξει, και κανείς δεν μπορεί να σου επαναφέρει τον κύριο κωδικό.",
      "create.pw": "Κύριος κωδικός", "create.pw2": "Γράψ’ τον ξανά",
      "create.hint": "Τουλάχιστον {n} χαρακτήρες. Μια φράση 5–6 τυχαίων λέξεων είναι καλή επιλογή.",
      "create.go": "Δημιουργία", "create.short": "Χρησιμοποίησε τουλάχιστον {n} χαρακτήρες.",
      "create.mismatch": "Οι δύο κωδικοί δεν είναι ίδιοι.",
      "create.weak": "Αυτός ο κωδικός είναι αδύναμος. Βάλε μεγαλύτερο ή μια φράση.",
      "create.busy": "Δημιουργία της κρύπτης…",
      "lock.title": "Η κρύπτη είναι κλειδωμένη", "lock.text": "Γράψε τον κύριο κωδικό για να ανοίξεις τους κωδικούς σου.",
      "lock.go": "Ξεκλείδωμα", "lock.busy": "Άνοιγμα…", "lock.wrong": "Λάθος κύριος κωδικός.",
      "lock.useRk": "Τον ξέχασες; Χρησιμοποίησε το κλειδί ανάκτησης",
      "lock.noWasm": "Αυτός ο browser δεν μπορεί να τρέξει την παραγωγή κλειδιού που χρησιμοποιεί η κρύπτη (λείπει το WebAssembly).",
      "lock.fail": "Η κρύπτη δεν άνοιξε.",
      "lock.newer": "Αυτή η κρύπτη φτιάχτηκε από νεότερη έκδοση του orOS. Ενημέρωσε το orOS για να την ανοίξεις.",
      "rk.title": "Άνοιγμα με το κλειδί ανάκτησης", "rk.key": "Κλειδί ανάκτησης",
      "rk.newPw": "Νέος κύριος κωδικός", "rk.go": "Άνοιγμα και ορισμός νέου κωδικού",
      "rk.wrong": "Αυτό το κλειδί ανάκτησης δεν ανοίγει την κρύπτη.",
      "rk.none": "Αυτή η κρύπτη δεν έχει κλειδί ανάκτησης.",
      "rk.show.title": "Το κλειδί ανάκτησής σου",
      "rk.show.text": "Αν ξεχάσεις τον κύριο κωδικό, αυτό το κλειδί είναι ο μόνος τρόπος να μπεις ξανά. Γράψ’ το ή αποθήκευσέ το κάπου ασφαλές, μακριά από αυτή τη συσκευή. Εμφανίζεται μόνο τώρα.",
      "rk.show.ok": "Αποθήκευσα το κλειδί ανάκτησης", "rk.show.save": "Αποθήκευση σε αρχείο", "rk.show.copy": "Αντιγραφή",
      "rk.file": "Κλειδί ανάκτησης orOS Passwords\n\n{key}\n\nΚράτα αυτό το αρχείο κάπου ασφαλές, μακριά από τη συσκευή. Με αυτό ο καθένας μπορεί να ορίσει νέο κύριο κωδικό στην κρύπτη σου.\n",
      "open.search": "Αναζήτηση", "open.new": "Νέο", "open.menu": "Περισσότερα", "open.lock": "Κλείδωμα",
      "f.all": "Όλα", "f.fav": "Αγαπημένα", "f.totp": "Κωδικοί 2FA", "f.weak": "Αδύναμοι", "f.reused": "Επαναλαμβανόμενοι",
      "f.tag": "Ετικέτα", "f.anyTag": "Κάθε ετικέτα",
      "list.empty": "Η κρύπτη είναι άδεια. Πάτα Νέο για να προσθέσεις κωδικό, ή κάνε εισαγωγή από άλλη εφαρμογή στο Περισσότερα.",
      "list.none": "Δεν βρέθηκε τίποτα.", "list.count1": "1 εγγραφή", "list.count": "{n} εγγραφές",
      "badge.totp": "2FA", "badge.weak": "Αδύναμος", "badge.reused": "Επαναλαμβάνεται",
      "other.text": "Υπάρχει δεύτερη κρύπτη, φτιαγμένη σε άλλη συσκευή πριν συγχρονιστούν οι δύο. Άνοιξέ τη με τον δικό της κύριο κωδικό για να μεταφέρεις τις εγγραφές της εδώ, ή διάγραψέ τη.",
      "other.merge": "Μεταφορά των εγγραφών της εδώ", "other.delete": "Διαγραφή της",
      "other.pw": "Κύριος κωδικός της άλλης κρύπτης", "other.done": "{n} εγγραφές μεταφέρθηκαν εδώ.",
      "other.confirm": "Να διαγραφεί η άλλη κρύπτη με όλο το περιεχόμενό της, σε κάθε συσκευή; Δεν αναιρείται.",
      "v.back": "Πίσω", "v.edit": "Επεξεργασία", "v.delete": "Διαγραφή", "v.user": "Όνομα χρήστη", "v.pw": "Κωδικός",
      "v.totp": "Κωδικός δύο βημάτων", "v.urls": "Ιστότοποι", "v.notes": "Σημειώσεις", "v.fields": "Άλλα πεδία",
      "v.tags": "Ετικέτες", "v.hist": "Ιστορικό κωδικών", "v.modified": "Αλλαγή {d}", "v.created": "Δημιουργία {d}",
      "v.open": "Άνοιγμα", "v.copy": "Αντιγραφή", "v.show": "Εμφάνιση", "v.hide": "Απόκρυψη", "v.left": "{n} δλ",
      "v.badOtp": "Το μυστικό δύο βημάτων δεν διαβάζεται.",
      "v.delConfirm": "Διαγραφή του «{t}»; Αφαιρείται από κάθε συσκευή.",
      "v.deleted": "Διαγράφηκε", "v.undo": "Αναίρεση", "v.untitled": "(χωρίς τίτλο)",
      "e.title": "Τίτλος", "e.user": "Όνομα χρήστη ή e-mail", "e.pw": "Κωδικός", "e.urls": "Ιστότοποι (ένας ανά γραμμή)",
      "e.totp": "Μυστικό δύο βημάτων ή σύνδεσμος otpauth://", "e.scan": "Σάρωση QR", "e.notes": "Σημειώσεις",
      "e.tags": "Ετικέτες (χωρισμένες με κόμμα)", "e.fields": "Άλλα πεδία", "e.addField": "Προσθήκη πεδίου",
      "e.fName": "Όνομα", "e.fValue": "Τιμή", "e.fHidden": "Κρυφό", "e.fRemove": "Αφαίρεση πεδίου",
      "e.fav": "Αγαπημένο", "e.save": "Αποθήκευση", "e.cancel": "Ακύρωση", "e.new": "Νέα εγγραφή", "e.editing": "Επεξεργασία εγγραφής",
      "e.gen": "Δημιουργία", "e.genPw": "Κωδικός", "e.genPh": "Φράση",
      "e.genHint": "Με τις επιλογές των καρτελών Κωδικός και Φράση.",
      "e.empty": "Βάλε τουλάχιστον τίτλο, όνομα χρήστη ή κωδικό.",
      "e.badOtp": "Αυτό δεν είναι έγκυρο μυστικό δύο βημάτων.", "e.hotp": "Οι κωδικοί με μετρητή (HOTP) δεν υποστηρίζονται.",
      "e.discard": "Να απορριφθούν οι αλλαγές σου;", "e.saved": "Αποθηκεύτηκε",
      "scan.title": "Σάρωση QR δύο βημάτων", "scan.camera": "Χρήση κάμερας", "scan.stop": "Διακοπή κάμερας",
      "scan.file": "Επιλογή εικόνας", "scan.aim": "Στρέψε την κάμερα στον κωδικό QR.",
      "scan.none": "Δεν βρέθηκε κωδικός QR.", "scan.notOtp": "Αυτός ο κωδικός QR δεν είναι κωδικός δύο βημάτων.",
      "scan.denied": "Η κάμερα δεν είναι διαθέσιμη.", "scan.found": "Ο κωδικός δύο βημάτων διαβάστηκε.",
      "m.import": "Εισαγωγή", "m.export": "Εξαγωγή", "m.changePw": "Αλλαγή κύριου κωδικού",
      "m.newRk": "Νέο κλειδί ανάκτησης", "m.settings": "Ρυθμίσεις κλειδώματος", "m.delete": "Διαγραφή κρύπτης", "m.lock": "Κλείδωμα τώρα",
      "m.autofill": "Αυτόματη συμπλήρωση στο κινητό",
      "af.title": "Αυτόματη συμπλήρωση στο κινητό",
      "af.text": "Συμπληρώνει λογαριασμούς, κωδικούς 2FA, κάρτες και διευθύνσεις σε άλλες εφαρμογές και στον browser αυτού του κινητού. Το orOS δίνει στην εφαρμογή orOS ένα αντίγραφο κλειδωμένο με κλειδί που έχει μόνο αυτό το κινητό· το δακτυλικό, το πρόσωπο ή το κλείδωμα οθόνης το ανοίγει σε κάθε συμπλήρωση. ΑΦΜ, IBAN και αριθμοί ταυτότητας ή διαβατηρίου συμπληρώνονται μόνο όταν τους διαλέγεις εσύ· PIN καρτών και σημειώσεις δεν περιέχονται. Το αντίγραφο ανανεώνεται κάθε φορά που ξεκλειδώνεις ή αλλάζεις κάτι στους Κωδικούς εδώ.",
      "af.on": "Αυτόματη συμπλήρωση σε αυτό το κινητό",
      "af.svc.yes": "Το orOS είναι η υπηρεσία αυτόματης συμπλήρωσης του κινητού.",
      "af.svc.no": "Διάλεξε το orOS ως υπηρεσία αυτόματης συμπλήρωσης στις ρυθμίσεις του Android.",
      "af.svc.go": "Ρυθμίσεις Android",
      "af.pass": "Η αυτόματη συμπλήρωση σε αυτό το κινητό γίνεται από το orOS Passwords. Η εφαρμογή orOS του δίνει το σφραγισμένο αντίγραφο, ώστε να είναι πάντα ενημερωμένο.",
      "af.pass.yes": "Το orOS Passwords είναι η υπηρεσία αυτόματης συμπλήρωσης του κινητού.",
      "af.pass.no": "Διάλεξε το orOS Passwords ως υπηρεσία αυτόματης συμπλήρωσης στις ρυθμίσεις του Android.",
      "af.at": "Το αντίγραφο του κινητού ενημερώθηκε {d}",
      "af.never": "Δεν υπάρχει ακόμη αντίγραφο στο κινητό.",
      "af.wait": "Ετοιμάζονται τα κλειδιά του κινητού…",
      "af.apps": "Εφαρμογές: πρόσθεσε androidapp://<όνομα πακέτου> ως ιστότοπο ενός λογαριασμού, ή διάλεξε τον λογαριασμό μία φορά μέσα από την εφαρμογή.",
      "af.err": "Η αυτόματη συμπλήρωση στο κινητό απέτυχε: {e}",
      "af.offDone": "Η αυτόματη συμπλήρωση απενεργοποιήθηκε: το αντίγραφο και τα κλειδιά του κινητού διαγράφηκαν.",
      "m.bio": "Ξεκλείδωμα με δακτυλικό",
      "bio.title": "Ξεκλείδωμα με δακτυλικό ή πρόσωπο",
      "bio.text": "Άνοιγε τους Κωδικούς σε αυτό το κινητό με το δακτυλικό ή το πρόσωπό σου, χωρίς να γράφεις τον κύριο κωδικό. Ο κύριος κωδικός μένει το κλειδί της κρύπτης σου: δουλεύει πάντα εδώ και στις άλλες συσκευές σου. Το κινητό κρατά ένα αντίγραφο του κλειδιού της κρύπτης, κλειδωμένο με ένα κλειδί μέσα στο Android που ανοίγει μόνο με το δακτυλικό ή το πρόσωπό σου· το αντίγραφο δεν φεύγει ποτέ από το κινητό και δεν συγχρονίζεται. Το orOS ζητά τον κύριο κωδικό κάθε 14 μέρες και μία φορά αφού αλλάξει, για να μην τον ξεχάσεις.",
      "bio.on": "Ενεργοποίηση σε αυτό το κινητό",
      "bio.pw": "Κύριος κωδικός",
      "bio.pwHint": "Γράψ' τον, πάτησε Ενεργοποίηση και άγγιξε τον αισθητήρα ή κοίτα το κινητό.",
      "bio.off": "Απενεργοποίηση",
      "bio.isOn": "Ενεργό σε αυτό το κινητό από {d}",
      "bio.doneOn": "Το ξεκλείδωμα με δακτυλικό ενεργοποιήθηκε σε αυτό το κινητό.",
      "bio.doneOff": "Το ξεκλείδωμα με δακτυλικό απενεργοποιήθηκε: το αντίγραφο του κινητού διαγράφηκε.",
      "bio.wait": "Ρωτάω το κινητό…",
      "bio.update": "Η εφαρμογή orOS σε αυτό το κινητό δεν απαντά ακόμη. Ενημέρωσέ την (Εφαρμογές Koulaxizis ή το APK από τη σελίδα του orOS), άνοιξέ την ξανά και δοκίμασε πάλι.",
      "bio.can.none": "Πρόσθεσε πρώτα δακτυλικό ή πρόσωπο στις ρυθμίσεις του Android.",
      "bio.can.no-hw": "Αυτό το κινητό δεν έχει ξεκλείδωμα με δακτυλικό ή πρόσωπο που το Android θεωρεί ισχυρό.",
      "bio.can.no-lock": "Βάλε πρώτα κλείδωμα οθόνης στο κινητό.",
      "bio.can.old": "Χρειάζεται Android 9 ή νεότερο.",
      "bio.unlock": "Ξεκλείδωμα με δακτυλικό ή πρόσωπο",
      "bio.days": "Γράψε τον κύριο κωδικό: το orOS τον ζητά κάθε 14 μέρες, για να μην τον ξεχάσεις. Μετά το δακτυλικό δουλεύει ξανά.",
      "bio.changed": "Ο κύριος κωδικός άλλαξε: γράψ' τον μία φορά εδώ και μετά το δακτυλικό δουλεύει ξανά.",
      "bio.err.lockout": "Πάρα πολλές προσπάθειες. Γράψε τον κύριο κωδικό ή δοκίμασε αργότερα.",
      "bio.err.invalidated": "Προστέθηκε νέο δακτυλικό ή πρόσωπο στο κινητό, άρα το ξεκλείδωμα με δακτυλικό απενεργοποιήθηκε. Ενεργοποίησέ το ξανά από το Περισσότερα.",
      "bio.err.none": "Το κινητό δεν έχει πια το αντίγραφό του, άρα το ξεκλείδωμα με δακτυλικό απενεργοποιήθηκε. Ενεργοποίησέ το ξανά από το Περισσότερα.",
      "bio.err.timeout": "Το κινητό δεν απάντησε. Δοκίμασε ξανά.",
      "bio.err.failed": "Το ξεκλείδωμα με δακτυλικό δεν πέτυχε. Γράψε τον κύριο κωδικό.",
      "save.new": "Νέος λογαριασμός από {site}. Έλεγξέ τον και πάτα Αποθήκευση για να τον κρατήσεις.",
      "save.update": "Νέος κωδικός από {site}. Πάτα Αποθήκευση για να τον κρατήσεις· ο παλιός μένει στο ιστορικό.",
      "save.same": "Ο λογαριασμός για {site} είναι ήδη αποθηκευμένος.",
      "save.unlock": "Ένας λογαριασμός από {site} περιμένει. Ξεκλείδωσε για να τον αποθηκεύσεις.",
      "imp.title": "Εισαγωγή κωδικών", "imp.text": "Φέρε τους κωδικούς σου και τους κωδικούς δύο βημάτων από άλλη εφαρμογή. Όσες εγγραφές υπάρχουν ήδη παραλείπονται.",
      "imp.sources": "Διάλεξε το αρχείο εξαγωγής από Bitwarden, KeePass (.kdbx ή XML), 1Password (.1pux ή CSV), Proton Pass, LastPass, Dashlane, NordPass, Keeper, RoboForm, Zoho Vault, Enpass, Apple Passwords, Chrome, Edge, Firefox ή KeePassXC, ή ένα αντίγραφο ασφαλείας του Aegis ή του 2FAS. Τα αρχεία του KeePass, και τα αρχεία του Bitwarden, του Aegis και του 2FAS με κωδικό, ανοίγουν με τον κωδικό τους· τα άλλα αρχεία δεν πρέπει να είναι κρυπτογραφημένα.",
      "imp.filePw": "Κωδικός του αρχείου εξαγωγής",
      "imp.ga": "Google Authenticator",
      "imp.gaHint": "Στο Google Authenticator πήγαινε στη Μεταφορά λογαριασμών και μετά στην Εξαγωγή λογαριασμών. Διάλεξε ένα στιγμιότυπο οθόνης κάθε κωδικού QR, σάρωσέ τον με την κάμερα ή επικόλλησε τον σύνδεσμο otpauth-migration://. Πρόσθεσε τους κωδικούς QR τον έναν μετά τον άλλον και μετά κάνε την εισαγωγή.",
      "imp.link": "Σύνδεσμος του κωδικού QR ή το κείμενο ενός αρχείου εξαγωγής", "imp.read": "Ανάγνωση",
      "err.zero": "Το αρχείο έφτασε άδειο (0 bytes), άρα η επιλογή αρχείων αυτής της συσκευής δεν το παρέδωσε. Αντίγραψε το αρχείο στις Λήψεις και διάλεξέ το από εκεί, ή άνοιξέ το με μια εφαρμογή κειμένου, αντίγραψε όλο το κείμενο και επικόλλησέ το παρακάτω, στο «Σύνδεσμος του κωδικού QR ή το κείμενο ενός αρχείου εξαγωγής».",
      "imp.from": "Διαβάστηκε από {s}.", "imp.src.csv": "αρχείο CSV", "imp.src.otp": "σύνδεσμο δύο βημάτων",
      "imp.src.list": "λίστα συνδέσμων δύο βημάτων",
      "imp.otpApps": "Εφαρμογές δύο βημάτων: ένα αντίγραφο ή μια εξαγωγή από Aegis, 2FAS, Proton Authenticator, Ente Auth, Bitwarden Authenticator, andOTP, FreeOTP+, Stratum (Authenticator Pro) ή LastPass Authenticator, με ή χωρίς τον κωδικό του, ή ένα αρχείο .txt με συνδέσμους otpauth://. Google Authenticator: οι κωδικοί QR παρακάτω. Το Microsoft Authenticator και το Authy δεν έχουν εξαγωγή: δες τη Βοήθεια, «Μεταφορά κωδικών από Microsoft Authenticator ή Authy».",
      "imp.found": "Βρέθηκαν: {list}.",
      "imp.k.login": "{n} συνδέσεις", "imp.k.note": "{n} σημειώσεις", "imp.k.card": "{n} κάρτες", "imp.k.identity": "{n} ταυτότητες",
      "imp.k.alias": "{n} ψευδώνυμα", "imp.k.other": "{n} άλλα στοιχεία", "imp.k.code": "{n} κωδικοί δύο βημάτων",
      "imp.k1.login": "1 σύνδεση", "imp.k1.note": "1 σημείωση", "imp.k1.card": "1 κάρτα", "imp.k1.identity": "1 ταυτότητα",
      "imp.k1.alias": "1 ψευδώνυμο", "imp.k1.other": "1 άλλο στοιχείο", "imp.k1.code": "1 κωδικός δύο βημάτων",
      "imp.codes": "Κωδικοί δύο βημάτων: {a} μπαίνουν σε εγγραφές που ήδη έχεις (ίδιος ιστότοπος και λογαριασμός), {c} γίνονται δικές τους εγγραφές.",
      "imp.unsupported": "{u} κωδικοί μένουν έξω: υποστηρίζονται μόνο χρονικοί κωδικοί (TOTP) με SHA-1, SHA-256 ή SHA-512.",
      "imp.trash": "{r} στοιχεία του κάδου ή του αρχείου μένουν έξω.",
      "imp.batch": "Διαβάστηκε ο κωδικός QR {i} από {n}. Πρόσθεσε τον επόμενο ή κάνε τώρα την εισαγωγή.",
      "imp.deleteQr": "Διάγραψε τώρα τις εικόνες των κωδικών QR: όποιος τις έχει μπορεί να βγάζει τους κωδικούς σου.",
      "imp.pick": "Επιλογή αρχείου", "imp.kdbxPw": "Κωδικός του αρχείου KeePass", "imp.keyFile": "Αρχείο κλειδιού (αν έχει)",
      "imp.keyPick": "Επιλογή αρχείου κλειδιού", "imp.keyNone": "Χωρίς αρχείο κλειδιού", "imp.open": "Άνοιγμα",
      "imp.reading": "Ανάγνωση του αρχείου…",
      "imp.summary": "{n} νέες εγγραφές. {d} υπάρχουν ήδη. {s} κενές ή μη αναγνώσιμες.",
      "imp.attach": "{a} συνημμένα δεν εισάγονται (το orOS δεν κρατά αρχεία στην κρύπτη).",
      "imp.recycle": "{r} εγγραφές του κάδου ανακύκλωσης μένουν έξω.",
      "imp.go": "Εισαγωγή {n}", "imp.done": "Εισήχθησαν {n} εγγραφές.",
      "imp.delete": "Το αρχείο που εισήγαγες δεν είναι κρυπτογραφημένο. Διάγραψέ το τώρα.",
      "err.json": "Αυτό το αρχείο δεν είναι έγκυρο JSON.", "err.format": "Αυτό το αρχείο δεν είναι γνωστή εξαγωγή.",
      "err.encrypted": "Αυτή η εξαγωγή του Bitwarden ανοίγει μόνο στον δικό της λογαριασμό Bitwarden. Κάνε ξανά εξαγωγή ως «.json (Encrypted)» με τύπο «Password protected», ή ως «.json», και μετά εισήγαγέ την.",
      "err.wrongPw": "Λάθος κωδικός.",
      "err.empty": "Το αρχείο δεν έχει εγγραφές.", "err.notKdbx": "Αυτό δεν είναι βάση δεδομένων KeePass.",
      "err.kdbxVersion": "Αυτή η έκδοση KeePass δεν υποστηρίζεται (υποστηρίζονται KDBX 3.1 και 4).",
      "err.wrongKey": "Λάθος κωδικός ή αρχείο κλειδιού.", "err.twofish": "Η κρυπτογράφηση Twofish δεν υποστηρίζεται. Άλλαξέ την σε AES ή ChaCha20 στο KeePass και ξανακάνε την εισαγωγή.",
      "err.kdfParams": "Οι ρυθμίσεις παραγωγής κλειδιού αυτού του αρχείου δεν υποστηρίζονται.",
      "err.badFile": "Το αρχείο είναι κατεστραμμένο.", "err.noKey": "Γράψε τον κωδικό ή διάλεξε το αρχείο κλειδιού.",
      "err.storage": "Η αποθήκευση απέτυχε: ο χώρος της συσκευής γέμισε. Τίποτα δεν χάθηκε ακόμα· ελευθέρωσε λίγο χώρο.",
      "err.generic": "Κάτι πήγε στραβά.",
      "err.encProton": "Αυτή η εξαγωγή του Proton Pass είναι κρυπτογραφημένη (PGP). Κάνε ξανά εξαγωγή από το Proton Pass χωρίς κρυπτογράφηση, εισήγαγε εκείνο το αρχείο και μετά διάγραψέ το.",
      "err.encAegis": "Αυτό το αντίγραφο του Aegis είναι κρυπτογραφημένο. Κάνε ξανά εξαγωγή από το Aegis με την κρυπτογράφηση κλειστή, εισήγαγε εκείνο το αρχείο και μετά διάγραψέ το.",
      "err.enc2fas": "Αυτό το αντίγραφο του 2FAS έχει κωδικό. Κάνε ξανά εξαγωγή από το 2FAS χωρίς κωδικό, εισήγαγε εκείνο το αρχείο και μετά διάγραψέ το.",
      "err.encDashlane": "Αυτό το αρχείο του Dashlane (.dash) είναι κρυπτογραφημένο. Κάνε εξαγωγή από το Dashlane ως CSV, εισήγαγε το ZIP και μετά διάγραψέ το.",
      "err.toobig": "Αυτό το αρχείο είναι πολύ μεγάλο.",
      "err.noMemory": "Αυτή η συσκευή δεν μπόρεσε να δώσει στο κλειδί του αρχείου τη μνήμη που χρειάζεται. Άνοιξε το αρχείο σε υπολογιστή, ή κάνε ξανά εξαγωγή χωρίς κωδικό, εισήγαγε εκείνο το αρχείο και μετά διάγραψέ το.",
      "exp.title": "Εξαγωγή κωδικών", "exp.kdbx": "KeePass (.kdbx 4, κρυπτογραφημένο) — προτείνεται",
      "exp.bw": "Bitwarden (.json, ΜΗ κρυπτογραφημένο)",
      "exp.kdbxPw": "Κωδικός για το αρχείο", "exp.kdbxHint": "Το KeePass και το KeePassXC ανοίγουν το αρχείο με αυτόν τον κωδικό. Μπορεί να είναι ο κύριος κωδικός σου ή καινούργιος.",
      "exp.warn": "Το αρχείο Bitwarden έχει όλους τους κωδικούς σε απλό κείμενο. Όποιος το αποκτήσει τους διαβάζει όλους. Κάνε αμέσως την εισαγωγή και μετά διάγραψέ το.",
      "exp.ack": "Καταλαβαίνω ότι το αρχείο δεν είναι κρυπτογραφημένο",
      "exp.master": "Ο κύριος κωδικός σου", "exp.go": "Εξαγωγή", "exp.busy": "Κρυπτογράφηση…",
      "exp.done": "Εξήχθησαν {n} εγγραφές.",
      "cpw.title": "Αλλαγή κύριου κωδικού", "cpw.cur": "Τωρινός κύριος κωδικός", "cpw.new": "Νέος κύριος κωδικός",
      "cpw.again": "Γράψ’ τον ξανά", "cpw.go": "Αλλαγή", "cpw.done": "Ο κύριος κωδικός άλλαξε.",
      "cpw.note": "Τα παλαιότερα αντίγραφα ασφαλείας στο cloud ανοίγουν ακόμα με τον παλιό κωδικό.",
      "nrk.title": "Νέο κλειδί ανάκτησης", "nrk.text": "Το παλιό κλειδί ανάκτησης θα σταματήσει να λειτουργεί.",
      "set.title": "Ρυθμίσεις κλειδώματος", "set.after": "Κλείδωμα μετά από τόση ώρα χωρίς χρήση",
      "set.min": "{n} λεπτά", "set.hide": "Κλείδωμα μόλις φύγεις από την εφαρμογή ή αλλάξεις καρτέλα",
      "set.clip": "Οι κωδικοί που αντιγράφεις σβήνουν από το πρόχειρο μετά από 30 δευτερόλεπτα.",
      "set.due": "Υπενθυμίσεις λήξης στο Ημερολόγιο και στο Σήμερα",
      "set.dueHint": "Μόνο σε αυτή τη συσκευή. Τα Passwords κρατούν τότε, δίπλα στην κρύπτη, μια λίστα με το τι λήγει και πότε («Διαβατήριο», «Κάρτα πληρωμής» και η ημερομηνία, ποτέ τίτλος ή αριθμός), για να τη δείχνουν το Ημερολόγιο και το Σήμερα. Δεν είναι κρυπτογραφημένη και δεν φεύγει ποτέ από τη συσκευή· ο Βοηθός και το Claude δεν τη διαβάζουν ποτέ. Αν το κλείσεις, η λίστα σβήνεται.",
      "set.dueOn": "Το Ημερολόγιο και το Σήμερα δείχνουν πλέον τις ημερομηνίες λήξης.",
      "f.exp": "Λήγουν",
      "ph.title": "Φωτογραφίες",
      "ph.hint": "Μπροστά, πίσω ή σάρωση. Κάθε φωτογραφία κρυπτογραφείται σε αυτή τη συσκευή με δικό της κλειδί, που το έχει μόνο αυτή η εγγραφή· το αρχείο πηγαίνει στα Αρχεία (Passwords › Photos) και ταξιδεύει με τα αρχεία σου, αδιάβαστο χωρίς την κρύπτη. Η τοποθεσία και τα στοιχεία της κάμερας αφαιρούνται.",
      "ph.add": "Προσθήκη φωτογραφίας",
      "ph.remove": "Αφαίρεση",
      "ph.alt": "Φωτογραφία του εγγράφου",
      "ph.missing": "Δεν έχει έρθει ακόμα σε αυτή τη συσκευή· έρχεται με τα αρχεία σου.",
      "ph.bad": "Αυτή η φωτογραφία δεν άνοιξε.",
      "ph.readFail": "Αυτή η εικόνα δεν διαβάστηκε.",
      "ph.writeFail": "Οι φωτογραφίες δεν αποθηκεύτηκαν στα Αρχεία, οπότε δεν αποθηκεύτηκε τίποτα.",
      "ph.show": "Φωτογραφίες ({n})",
      "del.title": "Διαγραφή της κρύπτης", "del.text": "Διαγράφει κάθε κωδικό της κρύπτης, σε κάθε συσκευή που συγχρονίζεται με αυτή. Κάνε πρώτα εξαγωγή αν θέλεις να τους κρατήσεις. Δεν αναιρείται.",
      "del.go": "Διαγραφή της κρύπτης", "del.done": "Η κρύπτη διαγράφηκε.",
      "c.copied": "Αντιγράφηκε. Το πρόχειρο καθαρίζει σε 30 δευτερόλεπτα.", "c.copiedHidden": "Αντιγράφηκε ως ιδιωτικό: το Android δείχνει τελείες. Σβήνει σε 30 δευτερόλεπτα.", "c.copiedPlain": "Αντιγράφηκε",
      "c.fail": "Δεν έγινε αντιγραφή", "c.cleared": "Το πρόχειρο καθαρίστηκε",
      "locked.auto": "Η κρύπτη κλείδωσε μόνη της.", "locked": "Η κρύπτη κλείδωσε",
      "d.cancel": "Ακύρωση", "d.ok": "OK", "d.close": "Κλείσιμο", "d.delete": "Διαγραφή",
      "show": "Εμφάνιση", "hide": "Απόκρυψη", "busy": "Γίνεται…",
      "k.login": "Σύνδεση",
      "k.card": "Κάρτα πληρωμής",
      "k.identity": "Ταυτότητα",
      "k.address": "Διεύθυνση",
      "k.otp": "Κωδικός 2FA", "k.otpHint": "Κωδικός δύο βημάτων χωρίς αποθηκευμένο κωδικό σύνδεσης (από Aegis, 2FAS, Google Authenticator…)",
      "kf.otp": "Κωδικοί 2FA", "e.issuer": "Υπηρεσία", "e.account": "Λογαριασμός", "e.otpNeeded": "Πρόσθεσε το μυστικό ή σάρωσε τον κωδικό QR της υπηρεσίας.",
      "tab.entries": "Εγγραφές", "tab.codes": "Κωδικοί", "tab.label": "Εμφάνιση",
      "cd.empty": "Δεν υπάρχουν ακόμη κωδικοί δύο βημάτων. Πρόσθεσε έναν κωδικό 2FA από το Νέο, σάρωσε έναν κωδικό QR μέσα σε μια εγγραφή ή κάνε εισαγωγή από Aegis, 2FAS ή Google Authenticator.",
      "cd.none": "Κανένας κωδικός δεν ταιριάζει.", "cd.next": "Επόμενος {code}", "cd.tap": "Πάτησε έναν κωδικό για αντιγραφή.",
      "cd.count1": "1 κωδικός", "cd.count": "{n} κωδικοί",
      "qr.show": "Κωδικός QR", "qr.title": "Κωδικός QR για {name}", "qr.warn": "Όποιος δει ή φωτογραφίσει αυτόν τον κωδικό QR μπορεί να φτιάχνει τους κωδικούς σου για αυτόν τον λογαριασμό. Δείξ' τον μόνο για να μεταφέρεις τον λογαριασμό σε άλλη εφαρμογή και μετά κλείσ' τον.",
      "qr.go": "Εμφάνιση του κωδικού QR", "qr.fail": "Ο κωδικός QR δεν σχεδιάστηκε.", "qr.close": "Κλείσιμο",
      "exp.aegis": "Aegis (.json, κρυπτογραφημένο) — μόνο κωδικοί δύο βημάτων", "exp.2fas": "2FAS (.2fas, ΜΗ κρυπτογραφημένο) — μόνο κωδικοί δύο βημάτων",
      "exp.otpPw": "Κωδικός για το αρχείο", "exp.aegisHint": "Το Aegis ζητά αυτόν τον κωδικό όταν κάνεις εισαγωγή του αρχείου. Το 2FAS και άλλες εφαρμογές που διαβάζουν αρχεία Aegis μπορεί να τον ζητήσουν επίσης.",
      "exp.warn2fas": "Το αρχείο 2FAS έχει όλα τα μυστικά δύο βημάτων σε απλό κείμενο. Όποιος το αποκτήσει φτιάχνει τους κωδικούς σου. Κάνε αμέσως την εισαγωγή και μετά σβήσ' το.",
      "exp.noCodes": "Δεν υπάρχουν κωδικοί δύο βημάτων για εξαγωγή.", "exp.doneCodes": "Εξήχθησαν {n} κωδικοί δύο βημάτων.",
      "k.note": "Ασφαλής σημείωση",
      "k.pick": "Νέα εγγραφή",
      "k.pickText": "Τι θέλεις να φυλάξεις;",
      "k.loginHint": "Λογαριασμός σε ιστότοπο ή εφαρμογή",
      "k.cardHint": "Πιστωτική, χρεωστική ή προπληρωμένη κάρτα",
      "k.identityHint": "Το όνομά σου, στοιχεία επικοινωνίας, ΑΦΜ και ΑΜΚΑ",
      "k.addressHint": "Διεύθυνση σπιτιού, δουλειάς ή παράδοσης",
      "k.noteHint": "Κείμενο που ανοίγεις μόνο εσύ (κωδικοί ανάκτησης, συνδυασμοί)",
      "f.kind": "Τύπος",
      "f.anyKind": "Όλοι οι τύποι",
      "kf.login": "Συνδέσεις",
      "kf.card": "Κάρτες",
      "kf.identity": "Ταυτότητες",
      "kf.address": "Διευθύνσεις",
      "kf.note": "Ασφαλείς σημειώσεις",
      "cc.holder": "Όνομα κατόχου",
      "cc.num": "Αριθμός κάρτας",
      "cc.exp": "Λήξη (ΜΜ/ΕΕ)",
      "cc.cvv": "Κωδικός ασφαλείας (CVV)",
      "cc.pin": "PIN",
      "cc.bank": "Τράπεζα ή εκδότρια",
      "cc.urls": "Ιστότοπος τράπεζας",
      "id.honor": "Προσφώνηση (κ., κα, Δρ)",
      "id.first": "Όνομα",
      "id.middle": "Πατρώνυμο ή μεσαίο όνομα",
      "id.last": "Επώνυμο",
      "id.birth": "Ημερομηνία γέννησης",
      "id.email": "Email",
      "id.phone": "Τηλέφωνο",
      "id.company": "Εταιρεία",
      "id.idno": "Αριθμός ταυτότητας (ΑΔΤ)",
      "id.idexp": "Λήξη ταυτότητας",
      "id.pass": "Αριθμός διαβατηρίου",
      "id.passexp": "Λήξη διαβατηρίου",
      "id.lic": "Αριθμός διπλώματος οδήγησης",
      "id.licexp": "Λήξη διπλώματος",
      "id.tax": "ΑΦΜ",
      "id.ssn": "ΑΜΚΑ",
      "id.ins": "ΑΜΑ (αριθμός μητρώου ασφάλισης)",
      "id.iban": "IBAN",
      "id.secDocs": "Έγγραφα",
      "id.secNums": "Αριθμοί",
      "id.secPerson": "Πρόσωπο",
      "ad.name": "Παραλήπτης",
      "ad.street": "Οδός και αριθμός",
      "ad.line2": "Δεύτερη γραμμή",
      "ad.floor": "Όροφος ή διαμέρισμα",
      "ad.city": "Πόλη",
      "ad.zip": "Τ.Κ.",
      "ad.region": "Νομός ή περιφέρεια",
      "ad.country": "Χώρα",
      "ad.phone": "Τηλέφωνο",
      "note.text": "Κείμενο",
      "st.expired": "Έληξε",
      "st.soon": "Λήγει σύντομα",
      "cc.badNum": "Ο αριθμός δεν περνά τον έλεγχο της κάρτας. Έλεγξέ τον· μπορείς να τον αποθηκεύσεις και έτσι.",
      "cc.badExp": "Γράψε τη λήξη ως ΜΜ/ΕΕ.",
      "v.copySeq": "Αντιγραφή κατά σειρά",
      "v.copyNext": "Επόμενο: {what}",
      "v.copiedWhat": "Αντιγράφηκε: {what}.",
      "v.copyAddr": "Αντιγραφή διεύθυνσης",
      "v.copyName": "Αντιγραφή ονόματος",
      "v.convert": "Αυτή η εγγραφή μοιάζει με {kind} από άλλη εφαρμογή. Να γίνει {kind};",
      "v.convertGo": "Μετατροπή",
      "v.converted": "Έγινε η μετατροπή.",
      "e.newKind": "Νέα εγγραφή: {kind}",
      "e.editKind": "Επεξεργασία: {kind}",
      "e.countryNone": "Διάλεξε χώρα",
      "e.countryOther": "Άλλη (όπως γράφτηκε)",
      "k.wifi": "Δίκτυο Wi-Fi",
      "k.idcard": "Ταυτότητα (ΑΔΤ)",
      "k.passport": "Διαβατήριο",
      "k.license": "Δίπλωμα οδήγησης",
      "k.health": "Κάρτα υγείας",
      "k.bank": "Τραπεζικός λογαριασμός",
      "k.member": "Κάρτα μέλους",
      "k.software": "Άδεια λογισμικού",
      "k.crypto": "Πορτοφόλι crypto",
      "k.ssh": "Κλειδί SSH",
      "k.custom": "Δικό σου είδος",
      "k.wifiHint": "Όνομα δικτύου και κωδικός, με QR που σκανάρουν οι επισκέπτες",
      "k.idcardHint": "Αστυνομική ταυτότητα",
      "k.passportHint": "Αριθμός, ημερομηνίες και χώρα έκδοσης",
      "k.licenseHint": "Αριθμός, κατηγορίες και λήξη",
      "k.healthHint": "ΑΜΚΑ, ασφαλιστικός φορέας, ευρωπαϊκή κάρτα υγείας",
      "k.bankHint": "IBAN, BIC και αριθμός λογαριασμού",
      "k.memberHint": "Κάρτα πόντων, βιβλιοθήκης ή γυμναστηρίου, με barcode για το ταμείο",
      "k.softwareHint": "Κλειδί άδειας, έκδοση και παραγγελία",
      "k.cryptoHint": "Διεύθυνση και φράση ανάκτησης",
      "k.sshHint": "Ιδιωτικό και δημόσιο κλειδί, ή φτιάξε νέο",
      "k.customHint": "Δώσε όνομα στο είδος και πρόσθεσε τα δικά σου πεδία",
      "kf.wifi": "Δίκτυα Wi-Fi",
      "kf.idcard": "Ταυτότητες (ΑΔΤ)",
      "kf.passport": "Διαβατήρια",
      "kf.license": "Διπλώματα οδήγησης",
      "kf.health": "Κάρτες υγείας",
      "kf.bank": "Τραπεζικοί λογαριασμοί",
      "kf.member": "Κάρτες μέλους",
      "kf.software": "Άδειες λογισμικού",
      "kf.crypto": "Πορτοφόλια crypto",
      "kf.ssh": "Κλειδιά SSH",
      "kf.custom": "Δικά σου είδη",
      "kg.acc": "Λογαριασμοί",
      "kg.pay": "Χρήματα",
      "kg.docs": "Έγγραφα",
      "kg.home": "Σπίτι",
      "kg.other": "Άλλα",
      "kg.yours": "Τα είδη σου",
      "wf.ssid": "Όνομα δικτύου (SSID)",
      "wf.pw": "Κωδικός Wi-Fi",
      "wf.sec": "Ασφάλεια",
      "wf.hidden": "Κρυφό δίκτυο",
      "wf.sec.WPA": "WPA / WPA2",
      "wf.sec.SAE": "WPA3",
      "wf.sec.WEP": "WEP (παλιό)",
      "wf.sec.nopass": "Χωρίς (ανοιχτό δίκτυο)",
      "wf.qr": "QR για σύνδεση",
      "wf.qrTitle": "Σύνδεση στο {name}",
      "wf.qrWarn": "Όποιος σκανάρει ή φωτογραφίσει αυτόν τον κωδικό παίρνει τον κωδικό του Wi-Fi. Κλείσ' τον μόλις συνδεθεί ο επισκέπτης σου.",
      "wf.scan": "Σάρωση QR Wi-Fi",
      "wf.notWifi": "Αυτός ο κωδικός QR δεν είναι δίκτυο Wi-Fi.",
      "wf.read": "Το δίκτυο Wi-Fi διαβάστηκε.",
      "mrz.scan": "Ανάγνωση από το έγγραφο",
      "mrz.title": "Ανάγνωση των γραμμών κωδικού",
      "mrz.hint": "Φωτογράφισε τις δύο ή τρεις γραμμές με γράμματα και σημάδια <<<: στο κάτω μέρος της σελίδας με τη φωτογραφία στο διαβατήριο, στην πίσω όψη στην ταυτότητα. Κράτησέ το ίσιο, σε καλό φως, χωρίς αντανάκλαση. Η εικόνα διαβάζεται σε αυτή τη συσκευή και δεν κρατιέται.",
      "mrz.ask": "Η ανάγνωση χρειάζεται την αναγνώριση κειμένου των Αρχείων και του Σαρωτή & PDF (ελληνικά και αγγλικά). Την πρώτη φορά κατεβάζει μία φορά τη μηχανή· η εικόνα δεν φεύγει ποτέ από τη συσκευή.",
      "mrz.yes": "Λήψη και συνέχεια",
      "mrz.aim": "Γέμισε την εικόνα με τις γραμμές κωδικού και πάτα Ανάγνωση.",
      "mrz.snap": "Ανάγνωση",
      "mrz.reading": "Διαβάζω… {p} %",
      "mrz.none": "Δεν βρέθηκαν γραμμές κωδικού. Δοκίμασε πιο κοντά, πιο καθαρά και χωρίς αντανάκλαση.",
      "mrz.fail": "Η εικόνα δεν διαβάστηκε.",
      "mrz.offline": "Η μηχανή αναγνώρισης δεν κατέβηκε. Συνδέσου μία φορά στο διαδίκτυο και δοκίμασε ξανά.",
      "mrz.found": "Τα στοιχεία διαβάστηκαν και ελέγχθηκαν. Δες τα και αποθήκευσε.",
      "mrz.partial": "Τα στοιχεία διαβάστηκαν, αλλά κάποια δεν πέρασαν τον έλεγχο και έμειναν έξω. Δες τα και αποθήκευσε.",
      "nf.read": "Ανάγνωση κάρτας με NFC",
      "nf.done": "Ο αριθμός και η λήξη διαβάστηκαν. Τον κωδικό ασφαλείας (CVV) γράψ' τον εσύ: δεν υπάρχει ποτέ στο τσιπ.",
      "nf.off": "Το NFC είναι κλειστό. Άνοιξέ το στις ρυθμίσεις του Android και δοκίμασε ξανά.",
      "nf.timeout": "Δεν διαβάστηκε κάρτα. Δοκίμασε ξανά και κράτα την κάρτα ακίνητη στην πλάτη του κινητού.",
      "nf.unread": "Αυτή η κάρτα δεν διαβάστηκε. Κάποιες κάρτες δεν δίνουν τον αριθμό τους μέσω NFC: γράψ' τον με το χέρι.",
      "nf.unavailable": "Η ανάγνωση κάρτας θέλει την εφαρμογή orOS ή το orOS Passwords σε κινητό Android με NFC.",
      "v.trashConfirm": "Μεταφορά του «{t}» στον κάδο; Μένει εκεί {n} ημέρες σε κάθε συσκευή· την επαναφέρεις από Μενού › Κάδος.",
      "v.trashed": "Μεταφέρθηκε στον κάδο",
      "m.check": "Έλεγχος ασφάλειας",
      "m.trash": "Κάδος",
      "tr.title": "Κάδος",
      "tr.hint": "Οι διαγραμμένες εγγραφές περιμένουν εδώ {n} ημέρες σε κάθε συσκευή και μετά σβήνονται οριστικά. Δεν εμφανίζονται στην αναζήτηση, στην αυτόματη συμπλήρωση και στις εξαγωγές.",
      "tr.empty": "Ο κάδος είναι άδειος.",
      "tr.when": "Διαγράφηκε {d} · οριστικά {g}",
      "tr.restore": "Επαναφορά",
      "tr.restored": "Επανήλθε",
      "tr.now": "Οριστική διαγραφή",
      "tr.nowConfirm": "Οριστική διαγραφή του «{t}»; Δεν αναιρείται, σε καμία συσκευή.",
      "tr.emptyAll": "Άδειασμα κάδου",
      "tr.emptyConfirm": "Οριστική διαγραφή και των {n} εγγραφών του κάδου; Δεν αναιρείται, σε καμία συσκευή.",
      "tr.gone": "Διαγράφηκε οριστικά",
      "set.hibp": "Έλεγχος κωδικών σε γνωστές διαρροές (Have I Been Pwned)",
      "set.hibpHint": "Κλειστό αρχικά, μόνο σε αυτή τη συσκευή. Ο Έλεγχος ασφάλειας ρωτά τότε το Have I Been Pwned για κάθε κωδικό χωρίς να τον στείλει: φεύγουν μόνο οι 5 πρώτοι χαρακτήρες του αποτυπώματος SHA-1 και η σύγκριση γίνεται εδώ.",
      "ck.title": "Έλεγχος ασφάλειας",
      "ck.none": "Τίποτα εδώ.",
      "ck.more": "Και {n} ακόμα.",
      "ck.sum": "{n} πράγματα θέλουν την προσοχή σου.",
      "ck.allGood": "Όλα καλά: τίποτα δεν θέλει την προσοχή σου.",
      "ck.pwned": "Βρέθηκαν σε διαρροές",
      "ck.pwnedOff": "Κλειστό. Όταν είναι ανοιχτό, κάθε κωδικός αναζητείται στο Have I Been Pwned χωρίς να σταλεί (φεύγουν μόνο οι 5 πρώτοι χαρακτήρες του αποτυπώματος SHA-1).",
      "ck.turnOn": "Άνοιγμα και έλεγχος",
      "ck.seen": "Βρέθηκε {n} φορές σε διαρροές",
      "ck.unchecked": "{n} κωδικοί δεν ελέγχθηκαν ακόμα.",
      "ck.again": "Νέος έλεγχος",
      "ck.reused": "Ίδιοι κωδικοί σε πολλούς λογαριασμούς",
      "ck.weak": "Αδύναμοι κωδικοί",
      "ck.http": "Ιστότοποι χωρίς https",
      "ck.exp": "Έληξαν ή λήγουν σύντομα",
      "ck.pwnedHint": "Αυτοί οι κωδικοί υπάρχουν σε λίστες που χρησιμοποιούν οι επιτιθέμενοι. Άλλαξέ τους πρώτους.",
      "ck.reusedHint": "Μία διαρροή ανοίγει κάθε λογαριασμό με τον ίδιο κωδικό. Δώσε στον καθένα δικό του.",
      "ck.weakHint": "Μαντεύονται εύκολα. Φτιάξε με τη γεννήτρια έναν μακρύ κωδικό ή μια φράση.",
      "ck.httpHint": "Η σελίδα σύνδεσης δεν είναι κρυπτογραφημένη. Δες αν ο ιστότοπος δουλεύει με https:// και άλλαξε τη διεύθυνση.",
      "ck.expHint": "Ανανέωσέ τα και μετά άλλαξε εδώ την ημερομηνία λήξης.",
      "ck.checking": "Ελέγχω κωδικούς… {n} από {m}",
      "ck.offline": "Κάποιοι κωδικοί δεν ελέγχθηκαν. Συνδέσου στο διαδίκτυο και κάνε νέο έλεγχο.",
      "yes": "Ναι",
      "doc.first": "Όνομα",
      "doc.last": "Επώνυμο",
      "doc.birth": "Ημερομηνία γέννησης",
      "doc.issued": "Ημερομηνία έκδοσης",
      "doc.exp": "Ημερομηνία λήξης",
      "doc.auth": "Αρχή έκδοσης",
      "doc.country": "Χώρα",
      "ic.num": "Αριθμός ταυτότητας (ΑΔΤ)",
      "pp.num": "Αριθμός διαβατηρίου",
      "pp.nat": "Υπηκοότητα",
      "pp.place": "Τόπος γέννησης",
      "pp.sex": "Φύλο",
      "pp.country": "Χώρα έκδοσης",
      "pp.sex.F": "Γυναίκα (F)",
      "pp.sex.M": "Άνδρας (M)",
      "pp.sex.X": "Απροσδιόριστο (X)",
      "dl.num": "Αριθμός διπλώματος",
      "dl.cats": "Κατηγορίες (AM, A, B…)",
      "hc.holder": "Ασφαλισμένος",
      "hc.num": "ΑΜΚΑ",
      "hc.insurer": "Ασφαλιστικός φορέας",
      "hc.card": "Αριθμός κάρτας",
      "bk.holder": "Δικαιούχος",
      "bk.bank": "Τράπεζα",
      "bk.iban": "IBAN",
      "bk.bic": "BIC / SWIFT",
      "bk.acct": "Αριθμός λογαριασμού",
      "bk.phone": "Τηλέφωνο τράπεζας",
      "bk.urls": "Ιστότοπος τράπεζας",
      "mb.holder": "Όνομα μέλους",
      "mb.num": "Αριθμός μέλους",
      "mb.code": "Κωδικός στην κάρτα",
      "mb.code.": "Αυτόματα",
      "mb.code.qr": "Κωδικός QR",
      "mb.code.c128": "Barcode (Code 128)",
      "mb.code.ean13": "Barcode (EAN-13)",
      "mb.pin": "PIN",
      "mb.urls": "Ιστότοπος",
      "mb.show": "Δείξε στο ταμείο",
      "mb.noCode": "Αυτός ο αριθμός δεν σχεδιάζεται με τον κωδικό που διάλεξες.",
      "mb.bright": "Δυνάμωσε τη φωτεινότητα της οθόνης αν δεν το διαβάζει το μηχάνημα.",
      "sw.ver": "Έκδοση",
      "sw.key": "Κλειδί άδειας",
      "sw.email": "Email εγγραφής",
      "sw.order": "Αριθμός παραγγελίας",
      "sw.bought": "Ημερομηνία αγοράς",
      "sw.urls": "Ιστότοπος",
      "cw.net": "Δίκτυο (Bitcoin, Ethereum…)",
      "cw.addr": "Διεύθυνση",
      "cw.seed": "Φράση ανάκτησης",
      "cw.pass": "Κωδικός πορτοφολιού",
      "sh.priv": "Ιδιωτικό κλειδί",
      "sh.pub": "Δημόσιο κλειδί",
      "sh.fp": "Αποτύπωμα",
      "sh.pass": "Φράση πρόσβασης",
      "sh.gen": "Φτιάξε νέο κλειδί (Ed25519)",
      "sh.genDone": "Φτιάχτηκε νέο κλειδί. Αποθήκευσε για να μείνει· στους servers δίνεις μόνο το δημόσιο κλειδί.",
      "sh.genFail": "Αυτός ο browser δεν μπορεί να φτιάξει κλειδιά Ed25519.",
      "sh.replace": "Να αντικατασταθεί το κλειδί αυτής της εγγραφής με νέο;",
      "cu.type": "Όνομα είδους (π.χ. Κάρτα βιβλιοθήκης)",
      "cu.new": "Νέο: {type}",
      "cu.newHint": "Με τα πεδία του τελευταίου «{type}» σου",
      "id.split": "Χώρισε σε έγγραφα",
      "id.splitText": "Ταυτότητα, διαβατήριο, δίπλωμα και IBAN μπορούν να πάρουν το καθένα δική του εγγραφή με δικές του ημερομηνίες. Το όνομα και η ημερομηνία γέννησης αντιγράφονται· ΑΦΜ, ΑΜΚΑ και ΑΜΑ μένουν εδώ.",
      "id.splitGo": "Μετάφερε",
      "id.splitDone": "{n} έγγραφα έχουν πια δικές τους εγγραφές.",
      "addon": "Για συμπλήρωση και αποθήκευση λογαριασμών σε ιστότοπους, εγκατάστησε το πρόσθετο orOS για browser (useoros.online/download)."
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "passwords", LANG);

  function t(key, params) {
    var p = STRINGS[LANG] || STRINGS.en;
    var s = p[key] !== undefined ? p[key] : (STRINGS.en[key] !== undefined ? STRINGS.en[key] : key);
    if (params) Object.keys(params).forEach(function (k) { s = s.split("{" + k + "}").join(String(params[k])); });
    return s;
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(label, cls, onClick) {
    var b = el("button", cls || "act", label);
    b.type = "button";
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }
  function clear(n) { while (n && n.firstChild) n.removeChild(n.firstChild); }
  function padlock() {
    var NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "20"); s.setAttribute("height", "20");
    s.setAttribute("aria-hidden", "true");
    var r = document.createElementNS(NS, "rect");
    r.setAttribute("x", "5"); r.setAttribute("y", "10.5"); r.setAttribute("width", "14"); r.setAttribute("height", "10"); r.setAttribute("rx", "2");
    var p = document.createElementNS(NS, "path");
    p.setAttribute("d", "M8 10.5V7.5a4 4 0 0 1 8 0v3");
    [r, p].forEach(function (n) {
      n.setAttribute("fill", "none"); n.setAttribute("stroke", "currentColor"); n.setAttribute("stroke-width", "2");
      s.appendChild(n);
    });
    return s;
  }
  function secretInput(id, ac) {
    var i = el("input", "mono");
    i.type = "password"; if (id) i.id = id;
    i.autocomplete = ac || "off";
    i.setAttribute("autocapitalize", "off"); i.setAttribute("autocorrect", "off");
    i.spellcheck = false; i.setAttribute("data-lpignore", "true");
    return i;
  }
  function textInput(id) {
    var i = el("input"); i.type = "text"; if (id) i.id = id;
    i.autocomplete = "off"; i.setAttribute("autocapitalize", "off"); i.spellcheck = false;
    return i;
  }
  function labelled(text, input) {
    var w = el("label", "fld");
    w.appendChild(el("span", "fld-label", text));
    w.appendChild(input);
    return w;
  }
  // A password field with its own Show button.
  function showable(input) {
    var row = el("div", "pw-row");
    row.appendChild(input);
    var b = btn(t("show"), "act small", function () {
      var on = input.type === "password";
      input.type = on ? "text" : "password";
      b.textContent = t(on ? "hide" : "show");
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    b.setAttribute("aria-pressed", "false");
    row.appendChild(b);
    return row;
  }
  function fmtDate(ms) {
    try {
      return new Date(ms).toLocaleString(window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"),
        { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  function app() { return window.PwApp || null; }
  function toast(msg) { if (app()) app().toast(msg); }
  function errText(e) {
    var m = e && e.message;
    var map = { "json": "err.json", "format": "err.format", "encrypted": "err.encrypted", "empty": "err.empty",
                "not-kdbx": "err.notKdbx", "kdbx-version": "err.kdbxVersion", "wrong-key": "err.wrongKey", "wrong-password": "err.wrongPw",
                "twofish": "err.twofish", "kdf-params": "err.kdfParams", "kdf-unknown": "err.kdfParams",
                "bad-file": "err.badFile", "bad-xml": "err.badFile", "no-key": "err.noKey", "cipher-unknown": "err.badFile",
                "storage-full": "err.storage", "no-wasm": "lock.noWasm", "no-argon2": "lock.noWasm",
                "bad-kdf": "lock.newer", "future": "lock.newer",
                "encrypted-proton": "err.encProton", "encrypted-aegis": "err.encAegis", "encrypted-2fas": "err.enc2fas",
                "encrypted-dashlane": "err.encDashlane", "hotp": "e.hotp", "toobig": "err.toobig", "no-memory": "err.noMemory", "zero": "err.zero" };
    return t(map[m] || "err.generic");
  }

  // ---------- 2. State, storage, sync slice ----------
  var slice = PV.empty();
  var session = null;            // { kid, ek, ik } while unlocked
  var snap = null;               // decrypted snapshot while unlocked
  var blobSnaps = {};            // blob id -> decrypted snapshot (memory)
  var badBlobs = {};             // blob ids that did not open
  var view = { mode: "list", id: null, query: "", filter: "all", tag: "", kind: "", screen: "list" };
  var weakCache = {};
  var pending = null;            // { password, title?, urls? } handed from the generator or a share
  var saveQ = [];                // PW-AF3: logins handed over to be saved (memory only, max 10)
  var root = null;               // #vault

  function readStored() {
    try {
      var raw = localStorage.getItem(VAULT_KEY);
      return raw ? PV.normSlice(JSON.parse(raw)) : PV.empty();
    } catch (e) { return PV.empty(); }
  }
  function writeStored(s) {
    try { localStorage.setItem(VAULT_KEY, JSON.stringify(s)); }
    catch (e) { throw new Error("storage-full"); }
  }
  function primary() { return PV.isFuture(slice) ? null : PV.primaryKid(slice); }
  function vaultOf(k) { return slice.vaults[k] || null; }

  function syncApi() {
    try { return (window.parent && window.parent !== window && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }
  var suppress = false;
  function markDirty() {
    if (suppress) return;
    var api = syncApi();
    try { if (api && typeof api.markDirty === "function") api.markDirty(); } catch (e) {}
  }
  function sliceGet() {
    var raw = null;
    try { raw = localStorage.getItem(VAULT_KEY); } catch (e) { raw = null; }
    return raw ? readStored() : null;
  }
  function sliceSet(data) {
    if (!data || typeof data !== "object") return;
    var n = PV.normSlice(data);
    suppress = true;
    try { writeStored(n); } catch (e) { /* full: kept in memory, the next save retries */ }
    finally { suppress = false; }
    slice = n;
    onSliceChanged();
  }
  function registerSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice("passwords", sliceGet, sliceSet, VAULT_KEY, PV.mergeSlice);
  }

  function onSliceChanged() {
    if (session && !vaultOf(session.kid)) { lock(); toast(t("del.done")); return; }
    if (session) { enqueue(settle).then(function () { render(); dueSoon(); trashSweep(); }, render); return; }
    render();
  }

  // ---------- 3. Write queue ----------
  var chain = Promise.resolve();
  function noop() {}
  function enqueue(fn) {
    var p = chain.then(function () { return fn(); });
    chain = p.then(noop, noop);
    return p;
  }

  // Open every blob not yet seen and merge it into memory. Resolves
  // { ids (opened), merged (exactly those blobs) } or null.
  function absorb() {
    if (!session) return Promise.resolve(null);
    var s = session;
    slice = readStored();
    var V = vaultOf(s.kid);
    if (!V) return Promise.resolve(null);
    var ids = Object.keys(V.blobs);
    var p = Promise.resolve();
    ids.forEach(function (id) {
      if (blobSnaps[id] || badBlobs[id]) return;
      p = p.then(function () {
        if (session !== s) return;
        return PV.openBlob(s, id, V.blobs[id]).then(function (o) { blobSnaps[id] = PC.normSnap(o); },
                                                     function () { badBlobs[id] = 1; });
      });
    });
    return p.then(function () {
      if (session !== s) return null;
      var ok = ids.filter(function (id) { return blobSnaps[id]; });
      var merged = PC.emptySnap();
      ok.forEach(function (id) { merged = PC.mergeSnap(merged, blobSnaps[id]); });
      snap = snap ? PC.mergeSnap(snap, merged) : merged;
      return { ids: ok, all: ids.length, merged: merged };
    });
  }

  function put(sealed, merged) {
    var latest = readStored();
    var V = vaultOf(session.kid) || latest.vaults[session.kid];
    var next = PV.withVault(latest, session.kid, latest.vaults[session.kid] || V, sealed.id, sealed.blob);
    blobSnaps[sealed.id] = merged;
    writeStored(next);
    slice = next;
    markDirty();
  }

  // After unlock or a sync: one merge blob when several are left (two
  // devices write the same bytes), or a full save when memory knows
  // more than the stored blobs.
  function settle() {
    return absorb().then(function (r) {
      if (!r || !session) return;
      var V = vaultOf(session.kid);
      if (!V) return;
      if (PC.canon(snap) !== PC.canon(r.merged)) return writeSnap();
      if (r.ids.length > 1 && r.ids.length === r.all) {
        var s = session;
        return PV.sealMerge(s, V, r.ids, r.merged).then(function (x) { if (session === s) put(x, r.merged); });
      }
    });
  }
  function writeSnap() {
    var s = session, V = vaultOf(s.kid), mine = snap;
    if (!V) return Promise.reject(new Error("locked"));
    var ids = Object.keys(V.blobs).filter(function (id) { return blobSnaps[id]; });
    return PV.seal(s, V, mine, { ids: ids }).then(function (x) { if (session === s) put(x, mine); });
  }
  // fn(snapshot) -> new snapshot, applied after every stored blob is in.
  function save(fn) {
    return enqueue(function () {
      return absorb().then(function () {
        if (!session) throw new Error("locked");
        snap = fn(snap);
        return writeSnap();
      });
    }).then(function () { render(); afSoon(); dueSoon(); }, function (e) { toast(errText(e)); render(); throw e; });
  }

  // ---------- 4. Lock, auto-lock, clipboard ----------
  var lastActivity = Date.now(), lockTimer = null, totpTimer = null, picking = false;
  function prefs() { return app() ? app().prefs() : { lock: 5, lockHide: 1 }; }

  function lock(auto) {
    var was = !!session;
    session = null; snap = null; blobSnaps = {}; badBlobs = {}; weakCache = {}; pending = null; pwned = {}; pwnRange = {}; sweptPhotos = false;
    if (was) saveQ = [];         // locked while they waited: the person chose to lock
    view = { mode: "list", id: null, query: "", filter: "all", tag: "", kind: "", screen: "list" };
    clearInterval(totpTimer); totpTimer = null;
    closeDialogs();
    // PW-CLIP2: leaving the app locks it (lockHide); a copy the app holds
    // stays until its own CLIP_MS timer clears it, else the password was
    // gone before it could be pasted in the other app. Lock by hand
    // still clears it at once.
    if (clip.pending && clip.app && auto) { clearTimeout(clip.timer); clip.timer = null; clip.pending = false; clip.app = false; }
    else if (clip.pending) clearClip(true);
    if (root) { clear(root); render(); }
    if (was && auto) toast(t("locked.auto"));
  }
  function touch() { lastActivity = Date.now(); }
  function checkIdle() {
    if (!session) return;
    var mins = prefs().lock || 5;
    if (Date.now() - lastActivity > mins * 60000) lock(true);
  }

  var clip = { timer: null, pending: false, waitFocus: false, app: false };
  function writeClip(s) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(s).then(function () { return true; }, function () { return false; });
    }
    return Promise.resolve(false);
  }
  // PW-CLIP (BR-PHONE v14): in the orOS app and in orOS Passwords on
  // Android a secret is copied by the app, marked sensitive (Android
  // shows dots in its copy preview, keyboards leave it out of their
  // clipboard history) and cleared by the app after CLIP_MS even when
  // orOS is not on screen. Elsewhere, or when the app does not answer,
  // the plain web copy below (the web cannot mark it sensitive).
  function clipApp() {
    try {
      var p = window.parent && window.parent !== window ? window.parent.orosPhone : null;
      return p && p.clip && p.clipAvailable && p.clipAvailable() ? p : null;
    } catch (e) { return null; }
  }
  function copySecret(text, secret) {
    if (!text) return;
    var p = secret ? clipApp() : null;
    (p ? p.clip(text, CLIP_MS) : Promise.resolve(false)).then(function (byApp) {
      if (byApp) return "app";
      return writeClip(text).then(function (ok) { return ok ? "web" : ""; });
    }).then(function (how) {
      if (!how) { toast(t("c.fail")); return; }
      if (!secret) { toast(t("c.copiedPlain")); return; }
      // PW-CLIP: the toast says which way it went (the app, marked private, or the web)
      toast(t(how === "app" ? "c.copiedHidden" : "c.copied"));
      clip.pending = true; clip.waitFocus = false; clip.app = how === "app";
      clearTimeout(clip.timer);
      clip.timer = setTimeout(function () { clearClip(false); }, CLIP_MS);
    });
  }
  // Cleared even if something else was copied since: a vault cannot
  // read the clipboard without asking. Without focus the browser
  // refuses, so it is tried again at the next focus.
  function clearClip(quiet) {
    clearTimeout(clip.timer); clip.timer = null;
    if (!clip.pending) return;
    if (clip.app) {
      // The app clears its own copy at CLIP_MS; Lock clears it now.
      var p = clipApp();
      if (p && p.clipClear) p.clipClear();
      clip.pending = false; clip.waitFocus = false; clip.app = false;
      if (!quiet) toast(t("c.cleared"));
      return;
    }
    if (!document.hasFocus()) { clip.waitFocus = true; return; }
    writeClip("").then(function (done) {
      if (done) { clip.pending = false; clip.waitFocus = false; if (!quiet) toast(t("c.cleared")); }
      else clip.waitFocus = true;
    });
  }

  // ---------- 5. Screens: create, locked, recovery ----------
  function render() {
    if (!root) return;
    if (root.hidden) return;
    if (session) { renderOpen(); return; }
    clear(root);
    if (PV.isFuture(slice)) {
      var card = el("div", "card pv-card");
      card.appendChild(el("h2", "pv-h", t("lock.title")));
      card.appendChild(el("p", "warn", t("lock.newer")));
      root.appendChild(card);
      return;
    }
    if (!primary()) renderCreate(); else renderLocked();
  }

  function meterBox() {
    var m = el("div", "meter");
    var bar = el("div", "bar"); bar.appendChild(el("span", "fill")); m.appendChild(bar);
    var tx = el("div", "meter-text"); tx.appendChild(el("span", "m-label")); tx.appendChild(el("span", "m-bits"));
    m.appendChild(tx);
    m.update = function (pw) {
      var res = pw ? P.audit(pw) : null;
      var fill = m.querySelector(".fill");
      if (!res) { m.setAttribute("data-score", ""); fill.style.width = "0"; m.querySelector(".m-label").textContent = ""; m.querySelector(".m-bits").textContent = ""; return null; }
      m.setAttribute("data-score", String(res.score));
      fill.style.width = Math.max(6, Math.min(100, res.bits)) + "%";
      m.querySelector(".m-label").textContent = app() ? app().scoreLabel(res.score) : String(res.score);
      m.querySelector(".m-bits").textContent = "≈ " + Math.round(res.bits) + " bits";
      return res;
    };
    return m;
  }

  // Checks a new master password; returns an error text or "".
  function masterProblem(pw, pw2) {
    if (pw.length < MIN_MASTER) return t("create.short", { n: MIN_MASTER });
    if (pw !== pw2) return t("create.mismatch");
    var a = P.audit(pw);
    if (a && a.score < 3) return t("create.weak");
    return "";
  }

  function renderCreate() {
    var card = el("div", "card pv-card");
    card.appendChild(el("h2", "pv-h", t("create.title")));
    card.appendChild(el("p", "hint", t("create.text")));
    var pw = secretInput("pv-new1", "new-password"), pw2 = secretInput("pv-new2", "new-password");
    card.appendChild(labelled(t("create.pw"), showable(pw)));
    var meter = meterBox(); card.appendChild(meter);
    card.appendChild(labelled(t("create.pw2"), pw2));
    card.appendChild(el("p", "hint", t("create.hint", { n: MIN_MASTER })));
    var err = el("p", "hint err"); err.setAttribute("role", "alert"); err.hidden = true;
    card.appendChild(err);
    var go = btn(t("create.go"), "act primary wide");
    card.appendChild(go);
    pw.addEventListener("input", function () { meter.update(pw.value); err.hidden = true; });
    pw2.addEventListener("keydown", function (e) { if (e.key === "Enter") go.click(); });
    go.addEventListener("click", function () {
      var problem = masterProblem(pw.value, pw2.value);
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      go.disabled = true; go.textContent = t("create.busy");
      var secret = pw.value;
      PV.create(secret).then(function (v) {
        secret = null;
        var latest = readStored();
        if (PV.isFuture(latest) || PV.primaryKid(latest)) { throw new Error("exists"); }
        var next = PV.withVault(latest, v.kid, v.vault);
        writeStored(next);
        slice = next;
        markDirty();
        session = v.session; snap = PC.emptySnap(); blobSnaps = {}; badBlobs = {};
        touch(); yearStart();
        pw.value = ""; pw2.value = "";
        // A generated password or a shared link waiting for a vault
        // goes into the first entry (it would otherwise pop up later).
        if (pending) { var pp = pending; pending = null; openEditor(null, pp.password, pp); }
        else { render(); nextSave(); }
        showRecovery(v.recovery);
      }).catch(function (e) {
        go.disabled = false; go.textContent = t("create.go");
        if (e && e.message === "exists") { slice = readStored(); render(); return; }
        err.textContent = errText(e); err.hidden = false;
      });
    });
    root.appendChild(card);
    root.appendChild(el("p", "hint pv-foot", t("addon")));
    setTimeout(function () { try { pw.focus(); } catch (e) {} }, 0);
  }

  function renderLocked() {
    var card = el("div", "card pv-card");
    card.appendChild(el("h2", "pv-h", t("lock.title")));
    card.appendChild(el("p", "hint", t("lock.text")));
    var pw = secretInput("pv-master", "current-password");
    card.appendChild(labelled(t("create.pw"), showable(pw)));
    var err = el("p", "hint err"); err.setAttribute("role", "alert"); err.hidden = true;
    card.appendChild(err);
    var go = btn(t("lock.go"), "act primary wide");
    card.appendChild(go);
    var rk = btn(t("lock.useRk"), "link-btn");
    card.appendChild(rk);
    // PW-BIO: fingerprint or face first, the master password below it.
    var bioBox = el("div", "pv-bio-box");
    card.insertBefore(bioBox, card.children[2]);
    bioLockBox(bioBox, primary(), startSession, function (msg) { err.textContent = msg; err.hidden = !msg; });
    pw.addEventListener("keydown", function (e) { if (e.key === "Enter") go.click(); });
    go.addEventListener("click", function () {
      if (!pw.value) { pw.focus(); return; }
      var k = primary(), V = vaultOf(k);
      go.disabled = true; go.textContent = t("lock.busy"); err.hidden = true;
      PV.unlock(V, k, pw.value).then(function (s) {
        pw.value = "";
        bioTyped(k);
        startSession(s);
      }, function (e) {
        go.disabled = false; go.textContent = t("lock.go");
        err.textContent = e && e.message === "wrong-password" ? t("lock.wrong") :
                          (e && /^(no-wasm|no-argon2|bad-kdf)$/.test(e.message)) ? errText(e) : t("lock.fail");
        err.hidden = false;
        pw.select();
      });
    });
    rk.addEventListener("click", recoveryDialog);
    root.appendChild(card);
    // With the fingerprint button the phone's keyboard stays down.
    if (!bioReady(primary())) setTimeout(function () { try { pw.focus(); } catch (e) {} }, 0);
  }

  function startSession(s) {
    session = s; snap = null; blobSnaps = {}; badBlobs = {}; weakCache = {};
    view = { mode: "list", id: null, query: "", filter: "all", tag: "", kind: "", screen: "list" };
    touch();
    clear(root);
    root.appendChild(el("p", "hint pv-busy", t("lock.busy")));
    enqueue(settle).then(function () {
      afSoon(); dueSoon(); trashSweep(); yearStart();
      if (pending && session) { var p = pending; pending = null; openEditor(null, p.password, p); return; }
      if (wantCheck && session) { wantCheck = false; render(); checkDialog(); return; }
      render();
      nextSave();
    }, function (e) { toast(errText(e)); render(); });
  }

  function recoveryDialog() {
    var k = primary(), V = vaultOf(k);
    var d = dialog(t("rk.title"));
    if (!V || !V.rk) { d.body.appendChild(el("p", "hint", t("rk.none"))); d.actions(t("d.close")); return; }
    var key = textInput(); key.className = "mono"; key.placeholder = "XXXX-XXXX-…";
    var p1 = secretInput(null, "new-password"), p2 = secretInput(null, "new-password");
    d.body.appendChild(labelled(t("rk.key"), key));
    d.body.appendChild(labelled(t("rk.newPw"), showable(p1)));
    var meter = meterBox(); d.body.appendChild(meter);
    p1.addEventListener("input", function () { meter.update(p1.value); });
    d.body.appendChild(labelled(t("create.pw2"), p2));
    var err = d.error();
    d.actions(t("d.cancel"), t("rk.go"), function (done) {
      var problem = masterProblem(p1.value, p2.value);
      if (problem) { err(problem); return done(false); }
      PV.rewrap(V, k, { recovery: key.value }, p1.value).then(function (r) {
        return enqueue(function () {
          var latest = readStored();
          var next = PV.withVault(latest, k, r.vault);
          writeStored(next); slice = next; markDirty();
        }).then(function () {
          key.value = p1.value = p2.value = "";
          bioTyped(k);
          done(true);
          toast(t("cpw.done"));
          startSession(r.session);
        });
      }).catch(function (e) {
        err(e && e.message === "wrong-recovery" ? t("rk.wrong") : errText(e));
        done(false);
      });
    });
  }

  function showRecovery(code) {
    var d = dialog(t("rk.show.title"), { modal: true });
    d.body.appendChild(el("p", "hint", t("rk.show.text")));
    var box = el("p", "mono pv-rk", code);
    d.body.appendChild(box);
    var row = el("div", "pv-row");
    row.appendChild(btn(t("rk.show.copy"), "act", function () { copySecret(code, true); }));
    row.appendChild(btn(t("rk.show.save"), "act", function () {
      saveFile(new Blob([t("rk.file", { key: code })], { type: "text/plain" }), "oros-passwords-recovery-key.txt", "text/plain", "txt");
    }));
    d.body.appendChild(row);
    var ack = el("label", "pv-check");
    var cb = el("input"); cb.type = "checkbox";
    ack.appendChild(cb); ack.appendChild(el("span", "", t("rk.show.ok")));
    d.body.appendChild(ack);
    var ok = d.actions(null, t("d.close"), function (done) { code = null; box.textContent = ""; done(true); });
    ok.disabled = true;
    cb.addEventListener("change", function () { ok.disabled = !cb.checked; });
  }

  // ---------- 6. Open vault ----------
  // PW-K7: what is in the trash is left out of every list, fill and export.
  function entries() { return snap ? PC.live(snap.e) : []; }
  function byId(id) { return entries().filter(function (e) { return e.id === id; })[0] || null; }
  function isWeak(e) {
    if (!e.pw) return false;
    if (weakCache[e.pw] === undefined) { var a = P.audit(e.pw); weakCache[e.pw] = a ? a.score : 4; }
    return weakCache[e.pw] < 2;
  }

  function renderOpen() {
    clearInterval(totpTimer); totpTimer = null;
    if (view.mode === "view" && byId(view.id)) { renderEntry(byId(view.id)); return; }
    if (view.mode === "edit") return;           // the editor stays as it is (a sync does not wipe typing)
    view.mode = "list";
    clear(root);
    var others = Object.keys(slice.vaults).filter(function (k) { return k !== session.kid; });
    if (others.length) root.appendChild(otherBanner(others[0]));
    if (Object.keys(badBlobs).length) {
      root.appendChild(el("p", "warn", t("err.badFile")));
    }
    root.appendChild(screenTabs());
    var bar = el("div", "pv-toolbar");
    var q = el("input", "pv-search");
    q.type = "search"; q.id = "pv-search"; q.placeholder = t("open.search"); q.setAttribute("aria-label", t("open.search"));
    q.autocomplete = "off"; q.spellcheck = false; q.value = view.query;
    bar.appendChild(q);
    bar.appendChild(btn(t("open.new"), "act primary", function () { kindPicker(); }));
    var menuBtn = btn("⋯", "act pv-more", function () { openMenu(menuBtn); });
    menuBtn.setAttribute("aria-label", t("open.menu")); menuBtn.title = t("open.menu");
    menuBtn.setAttribute("aria-haspopup", "menu");
    bar.appendChild(menuBtn);
    var lockBtn = btn(null, "act pv-lock", function () { lock(false); toast(t("locked")); });
    lockBtn.appendChild(padlock());
    lockBtn.setAttribute("aria-label", t("open.lock")); lockBtn.title = t("open.lock");
    bar.appendChild(lockBtn);
    root.appendChild(bar);
    if (view.screen === "codes") {
      var cc = el("p", "hint pv-count"); cc.id = "pv-count";
      root.appendChild(cc);
      var cl = el("ul", "pv-list pv-codes"); cl.id = "pv-codes";
      root.appendChild(cl);
      q.addEventListener("input", function () { view.query = q.value; renderCodes(); });
      renderCodes();
      return;
    }

    var chips = el("div", "pv-chips");
    chips.setAttribute("role", "radiogroup");
    ["all", "fav", "totp", "weak", "reused", "exp"].forEach(function (f) {
      var c = btn(t("f." + f), "chip", function () { view.filter = f; renderList(); syncChips(); });
      c.setAttribute("role", "radio"); c.setAttribute("data-f", f);
      chips.appendChild(c);
    });
    var ksel = el("select", "chip-select pv-kind-sel");
    ksel.setAttribute("aria-label", t("f.kind"));
    [["", t("f.anyKind")]].concat(PK.KINDS.map(function (k) { return [k, t("kf." + k)]; })).forEach(function (o) {
      var op = el("option", "", o[1]); op.value = o[0]; ksel.appendChild(op);
    });
    ksel.value = view.kind;
    ksel.addEventListener("change", function () { view.kind = ksel.value; renderList(); });
    chips.appendChild(ksel);
    var tags = PC.allTags(entries());
    if (tags.length) {
      var sel = el("select", "chip-select");
      sel.setAttribute("aria-label", t("f.tag"));
      var o0 = el("option", "", t("f.anyTag")); o0.value = ""; sel.appendChild(o0);
      tags.forEach(function (tg) { var o = el("option", "", tg); o.value = tg; sel.appendChild(o); });
      if (tags.indexOf(view.tag) < 0) view.tag = "";
      sel.value = view.tag;
      sel.addEventListener("change", function () { view.tag = sel.value; renderList(); });
      chips.appendChild(sel);
    }
    root.appendChild(chips);
    function syncChips() {
      Array.prototype.forEach.call(chips.querySelectorAll(".chip"), function (c) {
        c.setAttribute("aria-checked", c.getAttribute("data-f") === view.filter ? "true" : "false");
      });
    }
    syncChips();
    var count = el("p", "hint pv-count"); count.id = "pv-count";
    root.appendChild(count);
    var ul = el("ul", "pv-list"); ul.id = "pv-list";
    root.appendChild(ul);
    q.addEventListener("input", function () { view.query = q.value; renderList(); });
    renderList();
  }

  function renderList() {
    var ul = $("pv-list"), count = $("pv-count");
    if (!ul) return;
    clear(ul);
    var all = entries();
    if (!all.length) { count.textContent = ""; ul.appendChild(el("li", "pv-empty hint", t("list.empty"))); return; }
    var re = view.filter === "reused" ? PC.reused(all) : null, now = Date.now();
    var list = PC.sortEntries(all.filter(function (e) {
      if (view.tag && e.tags.indexOf(view.tag) < 0 && !e.tags.some(function (x) { return x.indexOf(view.tag + "/") === 0; })) return false;
      if (view.kind && PK.kindOf(e) !== view.kind) return false;
      if (view.filter === "fav" && !e.fav) return false;
      if (view.filter === "totp" && !e.totp) return false;
      if (view.filter === "weak" && !isWeak(e)) return false;
      if (re && !re[e.id]) return false;
      if (view.filter === "exp" && !PK.status(e, now)) return false;
      return PC.matches(e, view.query);
    }));
    // PW-K4: Expiring, the nearest expiry date first
    if (view.filter === "exp") list = list.map(function (e) {
      return { e: e, d: PK.expiries(e).map(function (x) { return x.date; }).sort()[0] || "" };
    }).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; }).map(function (x) { return x.e; });
    count.textContent = list.length === 1 ? t("list.count1") : t("list.count", { n: list.length });
    if (!list.length) { ul.appendChild(el("li", "pv-empty hint", t("list.none"))); return; }
    list.forEach(function (e) {
      var li = el("li");
      var b = btn(null, "pv-item");
      var host = PC.hostOf(e), kind = PK.kindOf(e);
      var badge = el("span", "pv-badge" + (kind !== "login" ? " pv-badge-" + kind : ""),
                     KIND_ICON[kind] || ((e.title || host || e.user || "?").trim().charAt(0) || "?").toUpperCase());
      badge.setAttribute("aria-hidden", "true");
      b.appendChild(badge);
      var txt = el("span", "pv-item-text");
      txt.appendChild(el("span", "pv-item-title", (e.fav ? "★ " : "") + (e.title || host || t("v.untitled"))));
      txt.appendChild(el("span", "pv-item-sub", kind === "login" ? [e.user, host].filter(Boolean).join(" · ") :
        [t("k." + kind), PK.summary(e, countryName)].filter(Boolean).join(" · ")));
      b.appendChild(txt);
      var flags = el("span", "pv-flags");
      var st = typedStatus(e);
      if (st) flags.appendChild(el("span", "pv-flag warnf", t("st." + st)));
      if (e.totp) flags.appendChild(el("span", "pv-flag", t("badge.totp")));
      if (view.filter === "weak") flags.appendChild(el("span", "pv-flag warnf", t("badge.weak")));
      if (re) flags.appendChild(el("span", "pv-flag warnf", t("badge.reused")));
      b.appendChild(flags);
      b.addEventListener("click", function () { view.mode = "view"; view.id = e.id; renderOpen(); });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  function otherBanner(k) {
    var box = el("div", "warn pv-other");
    box.appendChild(el("p", "", t("other.text")));
    var row = el("div", "pv-row");
    row.appendChild(btn(t("other.merge"), "act", function () {
      var d = dialog(t("other.merge"));
      var pw = secretInput(null, "off");
      d.body.appendChild(labelled(t("other.pw"), showable(pw)));
      var err = d.error();
      d.actions(t("d.cancel"), t("imp.open"), function (done) {
        var V = vaultOf(k);
        if (!V) return done(true);
        PV.unlock(V, k, pw.value).then(function (s) {
          var p = Promise.resolve(PC.emptySnap());
          Object.keys(V.blobs).forEach(function (id) {
            p = p.then(function (acc) {
              return PV.openBlob(s, id, V.blobs[id]).then(function (o) { return PC.mergeSnap(acc, o); }, function () { return acc; });
            });
          });
          return p;
        }).then(function (theirs) {
          return save(function (mine) { return PC.mergeSnap(mine, theirs); }).then(function () {
            return enqueue(function () {
              var next = PV.withGone(readStored(), k);
              writeStored(next); slice = next; markDirty();
            });
          }).then(function () {
            done(true);
            toast(t("other.done", { n: theirs.e.length }));
            render();
          });
        }).catch(function (e) {
          err(e && e.message === "wrong-password" ? t("lock.wrong") : errText(e));
          done(false);
        });
      });
    }));
    row.appendChild(btn(t("other.delete"), "act danger", function () {
      confirmDialog(t("other.delete"), t("other.confirm"), t("d.delete")).then(function (yes) {
        if (!yes) return;
        enqueue(function () { var next = PV.withGone(readStored(), k); writeStored(next); slice = next; markDirty(); })
          .then(render, function (e) { toast(errText(e)); });
      });
    }));
    box.appendChild(row);
    return box;
  }

  // ---------- 7. Entry view ----------
  function rowCopy(label, value, opts) {
    opts = opts || {};
    var row = el("div", "pv-field");
    row.appendChild(el("span", "pv-field-label", label));
    var val = el("span", "pv-field-value" + (opts.mono ? " mono" : "") + (opts.pre ? " pre" : ""));
    var shown = !opts.secret;
    function paint() { val.textContent = shown ? value : "••••••••••"; }
    paint();
    row.appendChild(val);
    var acts = el("span", "pv-field-acts");
    if (opts.secret) {
      var sb = btn(t("v.show"), "act small", function () {
        shown = !shown; paint();
        sb.textContent = t(shown ? "v.hide" : "v.show");
        sb.setAttribute("aria-pressed", shown ? "true" : "false");
      });
      sb.setAttribute("aria-pressed", "false");
      acts.appendChild(sb);
    }
    if (opts.link) {
      var a = el("a", "act small", t("v.open"));
      a.href = opts.link; a.target = "_blank"; a.rel = "noopener noreferrer";
      acts.appendChild(a);
    }
    var cb = btn(t("v.copy"), "act small", function () { copySecret(value, !!opts.secret); });
    cb.setAttribute("aria-label", t("v.copy") + " " + label);
    acts.appendChild(cb);
    row.appendChild(acts);
    return row;
  }

  function renderEntry(e) {
    var kind = PK.kindOf(e);
    if (kind !== "login" && kind !== "otp") { renderTyped(e, kind); return; }
    clear(root);
    var head = el("div", "pv-toolbar");
    head.appendChild(btn("‹ " + t("v.back"), "act", function () { view.mode = "list"; view.id = null; renderOpen(); }));
    head.appendChild(el("span", "pv-spacer"));
    head.appendChild(btn(t("v.edit"), "act primary", function () { openEditor(e); }));
    head.appendChild(btn(t("v.delete"), "act danger", function () { deleteEntry(e); }));
    root.appendChild(head);
    var card = el("div", "card pv-detail");
    card.appendChild(el("h2", "pv-title", (e.fav ? "★ " : "") + (e.title || PC.hostOf(e) || t("v.untitled"))));
    var legacy = PK.legacyKind(e);
    if (legacy) card.appendChild(convertBanner(e, legacy));
    if (kind === "otp") card.appendChild(el("p", "hint pv-kind-line", t("k.otp")));
    if (e.user) card.appendChild(rowCopy(t(kind === "otp" ? "e.account" : "v.user"), e.user, {}));
    if (e.pw) {
      var r = rowCopy(t("v.pw"), e.pw, { secret: true, mono: true });
      var a = P.audit(e.pw);
      if (a) {
        var s = el("span", "pv-score", app() ? app().scoreLabel(a.score) : "");
        s.setAttribute("data-score", String(a.score));
        r.querySelector(".pv-field-label").appendChild(s);
      }
      card.appendChild(r);
    }
    if (e.totp) card.appendChild(totpRow(e));
    e.urls.forEach(function (u) { card.appendChild(rowCopy(t("v.urls"), u, { link: PC.safeUrl(u) })); });
    e.fields.filter(function (f) { return f.n !== PK.KIND_FIELD; }).forEach(function (f) {
      card.appendChild(rowCopy(f.n || t("v.fields"), f.v, { secret: !!f.h, mono: !!f.h }));
    });
    if (e.notes) {
      var n = el("div", "pv-field pv-notes");
      n.appendChild(el("span", "pv-field-label", t("v.notes")));
      n.appendChild(el("div", "pv-notes-text", e.notes));
      card.appendChild(n);
    }
    if (e.tags.length) {
      var tg = el("div", "pv-tags");
      e.tags.forEach(function (x) { tg.appendChild(el("span", "pv-tag", x)); });
      card.appendChild(tg);
    }
    if (e.hist.length) {
      var det = el("details", "pv-hist");
      det.appendChild(el("summary", "", t("v.hist") + " (" + e.hist.length + ")"));
      e.hist.forEach(function (h) { det.appendChild(rowCopy(fmtDate(h.t), h.pw, { secret: true, mono: true })); });
      card.appendChild(det);
    }
    card.appendChild(el("p", "hint", t("v.modified", { d: fmtDate(e.m) }) + " · " + t("v.created", { d: fmtDate(e.c) })));
    root.appendChild(card);
  }

  function totpRow(e) {
    var row = el("div", "pv-field pv-totp");
    row.appendChild(el("span", "pv-field-label", t("v.totp")));
    var o = PC.parseOtp(e.totp);
    if (o.error) { row.appendChild(el("span", "hint err", t("v.badOtp"))); return row; }
    var code = el("span", "pv-code mono", "··· ···");
    code.setAttribute("aria-live", "off");
    row.appendChild(code);
    var ring = el("span", "pv-left");
    row.appendChild(ring);
    var cur = "";
    var acts = el("span", "pv-field-acts");
    acts.appendChild(btn(t("v.copy"), "act small", function () { if (cur) copySecret(cur, true); }));
    acts.appendChild(btn(t("qr.show"), "act small pv-qr-btn", function () { qrDialog(e); }));
    row.appendChild(acts);
    var lastStep = -1;
    function tick() {
      if (!session || !document.body.contains(row)) { clearInterval(totpTimer); totpTimer = null; return; }
      var now = Date.now(), step = Math.floor(now / 1000 / o.period);
      var left = o.period - Math.floor(now / 1000) % o.period;
      ring.textContent = t("v.left", { n: left });
      ring.style.setProperty("--p", String(left / o.period));
      row.classList.toggle("ending", left <= 5);
      if (step !== lastStep) {
        lastStep = step;
        PC.totp(o, now).then(function (r) {
          cur = r.code;
          code.textContent = fmtCode(r.code);
        });
      }
    }
    tick();
    totpTimer = setInterval(tick, 1000);
    return row;
  }

  function deleteEntry(e) {
    // PW-K7: to the trash for 30 days (on every device), Undo at once
    confirmDialog(t("v.delete"), t("v.trashConfirm", { t: e.title || t("v.untitled"), n: PC.TRASH_DAYS }), t("d.delete")).then(function (yes) {
      if (!yes) return;
      view.mode = "list"; view.id = null;
      save(function (s) { return PC.moveToTrash(s, e.id); }).then(function () {
        if (app()) app().undoToast(t("v.trashed"), t("v.undo"), function () {
          save(function (s) { return PC.restore(s, e.id); });
        });
      }, noop);
    });
  }

  // ---------- 7b. Cards, identities, addresses, notes (PW-K1) ----------
  // Typed values live in reserved fields (pmkinds.js); everything is
  // put on the page with textContent only.
  var KIND_ICON = { card: "💳", identity: "👤", address: "🏠", otp: "⏱", note: "📝", wifi: "📶", idcard: "🪪",
                    passport: "🛂", license: "🚗", health: "🩺", bank: "🏦", member: "🎫", software: "💿",
                    crypto: "🪙", ssh: "🔐", custom: "🗂️" };
  var KPRE = PK.PRE;
  // The kinds of the New dialog, in groups (PW-K2).
  var KIND_GROUPS = [
    ["kg.acc", ["login", "otp", "ssh"]],
    ["kg.pay", ["card", "bank", "member", "crypto"]],
    ["kg.docs", ["identity", "idcard", "passport", "license", "health"]],
    ["kg.home", ["address", "wifi"]],
    ["kg.other", ["note", "software", "custom"]]
  ];
  var DOC_KINDS = ["idcard", "passport", "license"];
  var regionNames = null;
  function countryName(code) {
    if (!code || !/^[A-Z]{2}$/.test(code)) return code || "";
    try {
      if (!regionNames) regionNames = new Intl.DisplayNames([window.orosI18n ? window.orosI18n.locale(LANG) : LANG], { type: "region" });
      return regionNames.of(code) || code;
    } catch (e) { return code; }
  }
  function hasT(key) { return (STRINGS[LANG] || {})[key] !== undefined || STRINGS.en[key] !== undefined; }
  // A field's name: its own string, else the shared document one
  // (doc.first, doc.exp…), else the English export name.
  function kLabel(kind, key) {
    var k = KPRE[kind] + "." + key;
    if (hasT(k)) return t(k);
    if (hasT("doc." + key)) return t("doc." + key);
    return PK.EN[k] || key;
  }
  function optLabel(kind, key, v) {
    var k = KPRE[kind] + "." + key + "." + v;
    return hasT(k) ? t(k) : (v || "—");
  }
  function fmtDay(iso) {
    var d = PK.normDate(iso);
    if (!d) return iso || "";
    var p = d.split("-");
    try {
      return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString(
        window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"),
        { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    } catch (e) { return d; }
  }
  // "expired" | "soon" | "" for the list and the detail view.
  function typedStatus(e) { return PK.status(e); }
  function statusChip(s) {
    var c = el("span", "pv-flag warnf pv-st", t("st." + s));
    c.setAttribute("data-st", s);
    return c;
  }
  // One button that copies the next value each time (number, expiry,
  // code…), for forms the add-on cannot reach.
  function seqButton(items) {
    items = items.filter(function (x) { return x.value; });
    if (items.length < 2) return null;
    var i = 0;
    var wrap = el("div", "pv-row pv-seq");
    var next = el("span", "hint");
    var b = btn(t("v.copySeq"), "act primary", function () {
      var it = items[i];
      copySecret(it.value, !!it.secret);
      i = (i + 1) % items.length;
      paint();
    });
    function paint() { next.textContent = t("v.copyNext", { what: items[i].label }); }
    paint();
    wrap.appendChild(b); wrap.appendChild(next);
    return wrap;
  }
  function plainCopy(label, text) {
    return btn(label, "act", function () { copySecret(text, false); });
  }

  function kindPicker() {
    var d = dialog(t("k.pick"));
    d.body.appendChild(el("p", "hint", t("k.pickText")));
    var list = el("div", "pv-menu pv-kinds");
    function item(k, titleText, subText, go) {
      var b = btn(null, "pv-menu-item pv-kind", function () { d.close(); go(); });
      b.setAttribute("data-kind", k);
      var ic = el("span", "pv-badge" + (k !== "login" ? " pv-badge-" + k : ""), KIND_ICON[k] || "🔑");
      ic.setAttribute("aria-hidden", "true");
      b.appendChild(ic);
      var tx = el("span", "pv-item-text");
      tx.appendChild(el("span", "pv-item-title", titleText));
      tx.appendChild(el("span", "pv-item-sub", subText));
      b.appendChild(tx);
      list.appendChild(b);
      return b;
    }
    // "Your types": each type name of your own entries, with the fields
    // of its newest entry (PW-K2 templates; nothing extra is stored).
    var tpls = {};
    entries().forEach(function (e) {
      if (PK.kindOf(e) !== "custom") return;
      var name = (PK.dataOf(e).type || "").trim();
      if (name && (!tpls[name] || e.m > tpls[name].m)) tpls[name] = e;
    });
    var tplNames = Object.keys(tpls).sort(function (a, b) { return a.localeCompare(b); });
    var groups = KIND_GROUPS.slice();
    if (tplNames.length) groups.push(["kg.yours", null]);
    groups.forEach(function (g) {
      list.appendChild(el("h3", "pv-kind-group", t(g[0])));
      if (!g[1]) {
        tplNames.forEach(function (name) {
          item("custom", t("cu.new", { type: name }), t("cu.newHint", { type: name }), function () { openTypedEditor(null, "custom", tpls[name]); })
            .setAttribute("data-tpl", name);
        });
        return;
      }
      g[1].forEach(function (k) {
        item(k, t("k." + k), t("k." + k + "Hint"), function () {
          if (k === "login") openEditor(null);
          else if (k === "otp") openEditor(null, null, null, "otp");
          else openTypedEditor(null, k);
        });
      });
    });
    d.body.appendChild(list);
    d.actions(t("d.cancel"));
    var first = list.querySelector("button"); if (first) first.focus();
  }

  // A login made from another app's card / identity fields → offer to
  // turn it into its type (one save, Undo).
  function convertBanner(e, kind) {
    var box = el("div", "hint pv-convert");
    box.appendChild(el("p", "", t("v.convert", { kind: t("k." + kind).toLowerCase() })));
    box.appendChild(btn(t("v.convertGo"), "act small", function () {
      var keep = JSON.parse(JSON.stringify(e)), now = Date.now();
      var list = PK.fromLabels(e, kind, function () { return PC.newId(); }).map(function (x) {
        x.m = Math.max(now, e.m + 1); return x;
      });
      save(function (s) { list.forEach(function (x) { s = PC.upsert(s, x); }); return s; }).then(function () {
        view.mode = "view"; view.id = e.id;
        renderOpen();
        if (app()) app().undoToast(t("v.converted"), t("v.undo"), function () {
          var t2 = Date.now();
          save(function (s) {
            keep.m = Math.max(t2, list[0].m + 1);
            s = PC.upsert(s, keep);
            list.slice(1).forEach(function (x) { s = PC.remove(s, x.id, t2); });
            return s;
          });
        });
      }, noop);
    }));
    return box;
  }

  function renderTyped(e, kind) {
    clear(root);
    var head = el("div", "pv-toolbar");
    head.appendChild(btn("‹ " + t("v.back"), "act", function () { view.mode = "list"; view.id = null; renderOpen(); }));
    head.appendChild(el("span", "pv-spacer"));
    head.appendChild(btn(t("v.edit"), "act primary", function () { openTypedEditor(e, kind); }));
    head.appendChild(btn(t("v.delete"), "act danger", function () { deleteEntry(e); }));
    root.appendChild(head);
    var card = el("div", "card pv-detail pv-typed");
    card.setAttribute("data-kind", kind);
    var h = el("h2", "pv-title", (e.fav ? "★ " : "") + (e.title || t("v.untitled")));
    card.appendChild(h);
    var sub = el("p", "hint pv-kind-line", t("k." + kind));
    var st = typedStatus(e);
    if (st) { sub.appendChild(document.createTextNode(" ")); sub.appendChild(statusChip(st)); }
    card.appendChild(sub);
    var d = PK.dataOf(e);
    function row(key, opts) {
      if (!d[key]) return;
      opts = opts || {};
      var spec = PK.specOf(kind).filter(function (x) { return x.k === key; })[0] || {};
      var value = opts.value != null ? opts.value : d[key];
      var r = rowCopy(kLabel(kind, key), value, { secret: !!spec.h, mono: !!spec.h || opts.mono, pre: opts.pre });
      if (opts.status) {
        var s2 = opts.status(d[key]);
        if (s2 === "expired" || s2 === "soon") r.querySelector(".pv-field-label").appendChild(statusChip(s2));
      }
      card.appendChild(r);
    }
    if (kind === "card") {
      var br = PK.BRAND_NAME[PK.brand(d.num)];
      if (br) sub.insertBefore(document.createTextNode(br + " · "), sub.firstChild);
      var seq = seqButton([
        { label: kLabel("card", "num"), value: PK.digits(d.num), secret: true },
        { label: kLabel("card", "exp"), value: d.exp ? PK.expShort(d.exp) : "" },
        { label: kLabel("card", "cvv"), value: d.cvv, secret: true },
        { label: kLabel("card", "holder"), value: d.holder }
      ]);
      if (seq) card.appendChild(seq);
      row("holder");
      if (d.num) {
        var nr = rowCopy(kLabel("card", "num"), PK.digits(d.num), { secret: true, mono: true });
        // shown grouped, copied as plain digits
        var val = nr.querySelector(".pv-field-value"), shown = false;
        nr.querySelector(".pv-field-acts button").addEventListener("click", function () {
          shown = !shown; val.textContent = shown ? PK.groupNum(d.num) : "•••• " + PK.last4(d.num);
        });
        val.textContent = "•••• " + PK.last4(d.num);
        card.appendChild(nr);
      }
      row("exp", { value: PK.expShort(d.exp), mono: true, status: PK.expStatus });
      row("cvv"); row("pin"); row("bank");
      e.urls.forEach(function (u) { card.appendChild(rowCopy(t("cc.urls"), u, { link: PC.safeUrl(u) })); });
    } else if (kind === "identity") {
      var name = PK.fullName(d);
      var acts = el("div", "pv-row pv-seq");
      if (name) acts.appendChild(plainCopy(t("v.copyName"), [d.honor, name].filter(Boolean).join(" ")));
      if (acts.firstChild) card.appendChild(acts);
      ["honor", "first", "middle", "last"].forEach(function (k) { row(k); });
      if (d.birth) row("birth", { value: fmtDay(d.birth) });
      ["email", "phone", "company"].forEach(function (k) { row(k); });
      [["idno", "idexp"], ["pass", "passexp"], ["lic", "licexp"]].forEach(function (p) {
        row(p[0]);
        if (d[p[1]]) row(p[1], { value: fmtDay(d[p[1]]), status: PK.dateStatus });
      });
      ["tax", "ssn", "ins"].forEach(function (k) { row(k); });
      if (["idno", "pass", "lic", "iban"].some(function (k) { return d[k]; })) card.appendChild(splitBanner(e));
    } else if (kind === "address") {
      var lines = PK.addressLines(d, countryName);
      if (lines.length) {
        var blk = el("div", "pv-field pv-addr");
        blk.appendChild(el("span", "pv-field-label", t("k.address")));
        blk.appendChild(el("div", "pv-notes-text", lines.join("\n")));
        card.appendChild(blk);
        var ab = el("div", "pv-row pv-seq");
        ab.appendChild(plainCopy(t("v.copyAddr"), lines.join("\n")));
        card.appendChild(ab);
      }
      ["name", "street", "line2", "floor", "city", "zip", "region"].forEach(function (k) { row(k); });
      if (d.country) row("country", { value: countryName(d.country) });
      row("phone");
    } else if (kind === "note" && e.notes) {
      var nb = el("div", "pv-field pv-notes pv-secret-note");
      nb.appendChild(el("span", "pv-field-label", t("note.text")));
      var txt = el("div", "pv-notes-text mono", "••••••••••");
      nb.appendChild(txt);
      var na = el("span", "pv-field-acts");
      var shownN = false;
      var sb = btn(t("v.show"), "act small", function () {
        shownN = !shownN;
        txt.textContent = shownN ? e.notes : "••••••••••";
        sb.textContent = t(shownN ? "v.hide" : "v.show");
        sb.setAttribute("aria-pressed", shownN ? "true" : "false");
      });
      sb.setAttribute("aria-pressed", "false");
      na.appendChild(sb);
      na.appendChild(btn(t("v.copy"), "act small", function () { copySecret(e.notes, true); }));
      nb.appendChild(na);
      card.appendChild(nb);
    }
    if (PK.K2.indexOf(kind) >= 0) renderK2(card, e, kind, d, row, sub);
    var phs = PK.photosOf(e);
    if (phs.length) {
      var pr = el("div", "pv-row pv-seq");
      pr.appendChild(btn(t("ph.show", { n: phs.length }), "act", function () { photoDialog(e); }));
      card.appendChild(pr);
    }
    PK.visibleFields(e).forEach(function (f) { card.appendChild(rowCopy(f.n || t("v.fields"), f.v, { secret: !!f.h, mono: !!f.h })); });
    if (e.notes && kind !== "note") {
      var n = el("div", "pv-field pv-notes");
      n.appendChild(el("span", "pv-field-label", t("v.notes")));
      n.appendChild(el("div", "pv-notes-text", e.notes));
      card.appendChild(n);
    }
    if (e.tags.length) {
      var tg = el("div", "pv-tags");
      e.tags.forEach(function (x) { tg.appendChild(el("span", "pv-tag", x)); });
      card.appendChild(tg);
    }
    card.appendChild(el("p", "hint", t("v.modified", { d: fmtDate(e.m) }) + " · " + t("v.created", { d: fmtDate(e.c) })));
    root.appendChild(card);
  }


  // ---------- 7b2. Encrypted photos (PW-K5) ----------
  // Files under PmKinds.PHOTO_DIR on the orOS disk (window.parent.orosFS),
  // each sealed with its own AES-256-GCM key kept only in the entry.
  // Pictures are drawn again (max 2000 px, JPEG): no EXIF, no location.
  // Decrypted pictures live as blob: URLs only while shown.
  function photoFs() {
    try {
      var f = window.parent && window.parent !== window ? window.parent.orosFS : null;
      return f && typeof f.writeBlob === "function" && typeof f.readBlob === "function" && typeof f.rm === "function" ? f : null;
    } catch (e) { return null; }
  }
  function u8b64(u8) { var s = ""; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
  function b64u8(b) { var s = atob(b), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function hexId() {
    var a = new Uint8Array(8); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("");
  }
  // a picture file → JPEG bytes without metadata
  function photoJpeg(file) {
    return new Promise(function (resolve, reject) {
      if (!file || file.size > 40 * 1024 * 1024) { reject(new Error("big")); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, 2000 / Math.max(w, h || 1));
        URL.revokeObjectURL(url);
        if (!w || !h) { reject(new Error("img")); return; }
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
        var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        img.onerror = null; img.removeAttribute("src");
        cv.toBlob(function (b) {
          wipeCanvas(cv);
          if (!b) { reject(new Error("img")); return; }
          b.arrayBuffer().then(function (ab) { resolve(new Uint8Array(ab)); }, reject);
        }, "image/jpeg", 0.88);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("img")); };
      img.src = url;
    });
  }
  function photoSeal(bytes) {
    var id = hexId(), raw = new Uint8Array(32), iv = new Uint8Array(12);
    crypto.getRandomValues(raw); crypto.getRandomValues(iv);
    var key = u8b64(raw);
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]).then(function (k) {
      raw.fill(0);
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: new TextEncoder().encode(id) }, k, bytes);
    }).then(function (ct) {
      bytes.fill(0);
      return { id: id, field: PK.photoField(id, key, "image/jpeg"), blob: new Blob([PK.photoPack(iv, new Uint8Array(ct))], { type: "application/octet-stream" }) };
    });
  }
  // → Promise<Blob> of the picture, or a rejection ("missing" when the
  // file is not on this device yet, "bad" when it does not open)
  function photoOpen(p) {
    var fs = photoFs();
    if (!fs) return Promise.reject(new Error("missing"));
    return Promise.resolve().then(function () { return fs.readBlob(p.path); }).then(function (b) {
      if (!b) throw new Error("missing");
      return b.arrayBuffer();
    }, function () { throw new Error("missing"); }).then(function (ab) {
      var x = PK.photoUnpack(new Uint8Array(ab));
      if (!x) throw new Error("bad");
      var raw = b64u8(p.key);
      return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]).then(function (k) {
        raw.fill(0);
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: x.iv, additionalData: new TextEncoder().encode(p.id) }, k, x.ct);
      });
    }).then(function (pt) { return new Blob([pt], { type: p.type }); },
      function (e) { throw new Error(e && e.message === "missing" ? "missing" : "bad"); });
  }
  // one picture: from the memory copy of a photo just added, else the file
  function photoThumb(p, cache, urls, onRemove) {
    var fig = el("figure", "pv-photo");
    var box = el("div", "pv-photo-box", "…");
    fig.appendChild(box);
    (cache && cache[p.id] ? Promise.resolve(cache[p.id]) : photoOpen(p)).then(function (b) {
      var u = URL.createObjectURL(b); urls.push(u);
      var img = el("img"); img.alt = t("ph.alt"); img.src = u; img.decoding = "async";
      clear(box); box.appendChild(img);
    }, function (e) { box.textContent = t(e && e.message === "missing" ? "ph.missing" : "ph.bad"); box.classList.add("hint"); });
    if (onRemove) fig.appendChild(btn(t("ph.remove"), "act small", function () { onRemove(fig); }));
    return fig;
  }
  // the editor's part: → { fields(), write(), afterSave(), cancel() }
  function photoEditor(card, e, onChange) {
    var list = e ? PK.photosOf(e).map(function (p) {
      return { p: p, field: e.fields.filter(function (f) { return f.n === PK.PHOTO_PRE + p.id; })[0] };
    }) : [];
    var added = [], removed = [], urls = [], cache = {};
    card.appendChild(el("h3", "pv-sub", t("ph.title")));
    card.appendChild(el("p", "hint", t("ph.hint")));
    var grid = el("div", "pv-photos"); card.appendChild(grid);
    var msg = el("p", "hint err"); msg.setAttribute("role", "alert"); msg.hidden = true; card.appendChild(msg);
    var addBtn = btn("+ " + t("ph.add"), "act", function () {
      if (list.length >= PK.PHOTO_MAX) return;
      pickFile("image/*").then(function (f) {
        if (!f) return;
        msg.hidden = true; addBtn.disabled = true;
        photoJpeg(f).then(function (bytes) {
          var shown = new Blob([bytes], { type: "image/jpeg" });
          return photoSeal(bytes).then(function (x) {
            cache[x.id] = shown;
            var it = { p: { id: x.id, path: PK.photoPath(x.id), type: "image/jpeg" }, field: x.field, blob: x.blob };
            list.push(it); added.push(it); draw(); onChange();
          });
        }).catch(function () { msg.textContent = t("ph.readFail"); msg.hidden = false; }).then(function () { addBtn.disabled = false; });
      });
    });
    var addRow = el("div", "pv-row"); addRow.appendChild(addBtn); card.appendChild(addRow);
    function draw() {
      urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = [];
      clear(grid);
      list.forEach(function (it) {
        grid.appendChild(photoThumb(it.p, cache, urls, function () {
          list.splice(list.indexOf(it), 1);
          var i = added.indexOf(it);
          if (i >= 0) added.splice(i, 1); else removed.push(it);
          delete cache[it.p.id];
          draw(); onChange();
        }));
      });
      addBtn.hidden = list.length >= PK.PHOTO_MAX;
    }
    draw();
    function wipe() { urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; cache = {}; }
    return {
      fields: function () { return list.map(function (it) { return it.field; }).filter(Boolean); },
      write: function () {
        var fs = photoFs();
        if (!added.length) return Promise.resolve();
        if (!fs) return Promise.reject(new Error("fs"));
        return added.reduce(function (pr, it) {
          return pr.then(function () { return fs.writeBlob(it.p.path, it.blob); });
        }, Promise.resolve());
      },
      afterSave: function () {
        var fs = photoFs();
        removed.forEach(function (it) { if (fs) Promise.resolve().then(function () { return fs.rm(it.p.path); }).catch(function () {}); });
        added = []; removed = []; wipe();
      },
      cancel: function () { added = []; removed = []; wipe(); }
    };
  }
  // the entry's photos, opened only on request; nothing kept on close
  function photoDialog(e) {
    var d = dialog(t("ph.title"));
    var grid = el("div", "pv-photos pv-photos-big"); d.body.appendChild(grid);
    var urls = [];
    PK.photosOf(e).forEach(function (p) { grid.appendChild(photoThumb(p, null, urls, null)); });
    d.onClose(function () { urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; clear(grid); });
    d.actions(t("d.close"));
  }
  // A deleted entry's files stay for now (Undo, other devices): the
  // 30-day trash (round 2 item 11) clears files no entry names.

  // ---------- 7c. The PW-K2 kinds ----------
  function renderK2(card, e, kind, d, row, sub) {
    if (kind === "custom" && d.type && sub.firstChild) sub.firstChild.textContent = d.type;
    var acts = el("div", "pv-row pv-seq");
    if (kind === "wifi" && d.ssid) acts.appendChild(btn(t("wf.qr"), "act primary", function () { wifiQrDialog(e, d); }));
    if (kind === "member" && d.num) acts.appendChild(btn(t("mb.show"), "act primary", function () { memberDialog(e, d); }));
    if (DOC_KINDS.indexOf(kind) >= 0 && (d.first || d.last)) {
      acts.appendChild(plainCopy(t("v.copyName"), [d.first, d.last].filter(Boolean).join(" ")));
    }
    if (acts.firstChild) card.appendChild(acts);
    if (kind !== "custom") PK.specOf(kind).forEach(function (s) {
      if (!d[s.k]) return;
      if (s.t === "date") row(s.k, { value: fmtDay(d[s.k]), status: /exp$/.test(s.k) ? PK.dateStatus : null });
      else if (s.t === "country") row(s.k, { value: countryName(d[s.k]) });
      else if (s.t === "opt") row(s.k, { value: optLabel(kind, s.k, d[s.k]) });
      else if (s.t === "bool") row(s.k, { value: t("yes") });
      else if (s.t === "multi") row(s.k, { mono: true, pre: true });
      else row(s.k, { mono: ["num", "iban", "bic", "acct", "addr", "fp", "key"].indexOf(s.k) >= 0 });
    });
    if (PK.URL_KINDS.indexOf(kind) >= 0) {
      e.urls.forEach(function (u) { card.appendChild(rowCopy(kLabel(kind, "urls"), u, { link: PC.safeUrl(u) })); });
    }
  }

  // A QR code on a canvas (white quiet zone of 4 modules).
  function qrCanvas(Q, text, label) {
    var qr = Q.encode(text, { ecl: "M" });
    var scale = Math.max(3, Math.floor(260 / (qr.size + 8)));
    var canvas = el("canvas", "pv-qr-canvas");
    canvas.width = canvas.height = (qr.size + 8) * scale;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    var cx = canvas.getContext("2d");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.fillStyle = "#000";
    for (var y = 0; y < qr.size; y++) for (var x = 0; x < qr.size; x++) {
      if (qr.modules[y][x]) cx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
    }
    return canvas;
  }
  // A linear barcode (modules from PmKinds) with a quiet zone of 10.
  function barCanvas(modules, label) {
    var n = modules.length + 20, scale = Math.max(2, Math.min(4, Math.floor(320 / n)));
    var canvas = el("canvas", "pv-bar-canvas");
    canvas.width = n * scale; canvas.height = 110;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    var cx = canvas.getContext("2d");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.fillStyle = "#000";
    modules.forEach(function (m, i) { if (m) cx.fillRect((i + 10) * scale, 8, scale, canvas.height - 16); });
    return canvas;
  }
  function wipeCanvas(c) {
    if (!c) return;
    var cx = c.getContext("2d"); if (cx) cx.clearRect(0, 0, c.width, c.height);
    c.width = c.height = 0;
  }
  // Wi-Fi: the join QR only after a tap (it carries the password).
  function wifiQrDialog(e, d) {
    var name = d.ssid || e.title;
    var dl = dialog(t("wf.qrTitle", { name: name }));
    dl.body.appendChild(el("p", "warn", t("wf.qrWarn")));
    var box = el("div", "pv-qr"); dl.body.appendChild(box);
    var err = dl.error(), canvas = null;
    dl.onClose(function () { wipeCanvas(canvas); clear(box); });
    var go = dl.actions(t("qr.close"), t("qr.go"), function (done) {
      loadQrEncoder().then(function (Q) {
        if (!session) return done(true);
        canvas = qrCanvas(Q, PK.wifiQr(d), t("wf.qrTitle", { name: name }));
        clear(box); box.appendChild(canvas);
        box.appendChild(el("p", "pv-big mono", d.ssid));
        go.hidden = true;
        done(false);
      }).catch(function () { err(t("qr.fail")); done(false); });
    });
  }
  // Membership card at the till: its code big, its number under it.
  function memberDialog(e, d) {
    var dl = dialog(e.title || t("k.member"));
    var box = el("div", "pv-qr pv-member-code"); dl.body.appendChild(box);
    var canvas = null;
    dl.onClose(function () { wipeCanvas(canvas); clear(box); });
    function after() {
      box.appendChild(el("p", "pv-big mono", d.num));
      dl.body.appendChild(el("p", "hint", t("mb.bright")));
    }
    if (d.code === "qr") {
      loadQrEncoder().then(function (Q) {
        canvas = qrCanvas(Q, d.num, e.title || t("k.member")); box.appendChild(canvas); after();
      }).catch(function () { box.appendChild(el("p", "hint err", t("qr.fail"))); after(); });
    } else {
      var bc = PK.memberCode(d);
      if (bc) { canvas = barCanvas(bc.modules, e.title || t("k.member")); box.appendChild(canvas); }
      else box.appendChild(el("p", "hint err", t("mb.noCode")));
      after();
    }
    dl.actions(t("d.close"));
  }
  // An identity's ID card, passport, licence and IBAN → their own
  // entries (one save, Undo).
  function splitBanner(e) {
    var box = el("div", "hint pv-convert");
    box.appendChild(el("p", "", t("id.splitText")));
    box.appendChild(btn(t("id.split"), "act small", function () {
      var keep = JSON.parse(JSON.stringify(e));
      var r = PK.splitIdentity(e, { idcard: t("k.idcard"), passport: t("k.passport"), license: t("k.license"), bank: t("k.bank") },
                               function () { return PC.newId(); }, Date.now());
      if (!r) return;
      save(function (s) {
        s = PC.upsert(s, r.person);
        r.docs.forEach(function (x) { s = PC.upsert(s, x); });
        return s;
      }).then(function () {
        renderOpen();
        if (app()) app().undoToast(t("id.splitDone", { n: r.docs.length }), t("v.undo"), function () {
          var t2 = Date.now();
          save(function (s) {
            keep.m = Math.max(t2, r.person.m + 1);
            s = PC.upsert(s, keep);
            r.docs.forEach(function (x) { s = PC.remove(s, x.id, t2); });
            return s;
          });
        });
      }, noop);
    }));
    return box;
  }
  // A new Ed25519 key in OpenSSH form (WebCrypto) → { priv, pub, fp }.
  function makeSshKey(comment) {
    var c = window.crypto && window.crypto.subtle, pub, seed;
    if (!c) return Promise.reject(new Error("no-crypto"));
    return c.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]).then(function (kp) {
      return Promise.all([c.exportKey("raw", kp.publicKey), c.exportKey("pkcs8", kp.privateKey)]);
    }).then(function (r) {
      pub = new Uint8Array(r[0]);
      var p8 = new Uint8Array(r[1]);
      seed = p8.slice(p8.length - 32);
      p8.fill(0);
      var chk = new Uint32Array(1); window.crypto.getRandomValues(chk);
      var k = PK.sshEd25519(pub, seed, comment, chk[0]);
      seed.fill(0);
      if (!k) throw new Error("ssh");
      return c.digest("SHA-256", k.blob).then(function (h) {
        return { priv: k.priv, pub: k.pub, fp: PK.sshFingerprint(new Uint8Array(h)) };
      });
    });
  }
  function sshFp(pubLine) {
    var blob = PK.sshBlob(pubLine);
    if (!blob || !(window.crypto && window.crypto.subtle)) return Promise.resolve("");
    return window.crypto.subtle.digest("SHA-256", blob).then(function (h) { return PK.sshFingerprint(new Uint8Array(h)); }, function () { return ""; });
  }
  // A text area that hides its text until Show (recovery phrases, keys).
  function showableArea(ta) {
    var row = el("div", "pw-row pv-area-row");
    ta.classList.add("pv-masked");
    row.appendChild(ta);
    var b = btn(t("show"), "act small", function () {
      var on = ta.classList.contains("pv-masked");
      ta.classList.toggle("pv-masked", !on);
      b.textContent = t(on ? "hide" : "show");
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    b.setAttribute("aria-pressed", "false");
    row.appendChild(b);
    return row;
  }

  // One custom field row (name, value, hidden), shared by both editors.
  function fieldRow(f, onRemove) {
    var r = el("div", "pv-frow");
    var n = textInput(); n.placeholder = t("e.fName"); n.value = f ? f.n : ""; n.setAttribute("aria-label", t("e.fName"));
    var v = f && f.h ? secretInput() : textInput(); v.placeholder = t("e.fValue"); v.value = f ? f.v : "";
    v.setAttribute("aria-label", t("e.fValue"));
    var hl = el("label", "pv-check small");
    var hc = el("input"); hc.type = "checkbox"; hc.checked = !!(f && f.h);
    hc.addEventListener("change", function () { v.type = hc.checked ? "password" : "text"; });
    hl.appendChild(hc); hl.appendChild(el("span", "", t("e.fHidden")));
    var rm = btn("×", "act small", function () { r.remove(); if (onRemove) onRemove(); });
    rm.setAttribute("aria-label", t("e.fRemove"));
    r.appendChild(n); r.appendChild(v); r.appendChild(hl); r.appendChild(rm);
    r.read = function () { return { n: n.value, v: v.value, h: hc.checked ? 1 : 0 }; };
    return r;
  }

  function countrySelect(value) {
    var sel = el("select", "pv-country");
    var o0 = el("option", "", t("e.countryNone")); o0.value = ""; sel.appendChild(o0);
    var coll;
    try { coll = new Intl.Collator(window.orosI18n ? window.orosI18n.locale(LANG) : LANG); } catch (e) { coll = null; }
    PK.COUNTRIES.map(function (c) { return [c, countryName(c)]; })
      .sort(function (a, b) { return coll ? coll.compare(a[1], b[1]) : (a[1] < b[1] ? -1 : 1); })
      .forEach(function (c) { var o = el("option", "", c[1]); o.value = c[0]; sel.appendChild(o); });
    if (value && !PK.countryCode(value)) {
      var ox = el("option", "", value + " · " + t("e.countryOther")); ox.value = value; sel.appendChild(ox);
    }
    sel.value = value ? (PK.countryCode(value) || value) : "";
    return sel;
  }

  // tpl (new "custom" entries only): an entry of the same own type
  // whose type name and field names (not values) the new one takes.
  function openTypedEditor(e, kind, tpl) {
    clearInterval(totpTimer); totpTimer = null;
    view.mode = "edit";
    clear(root);
    var isNew = !e;
    var d = e ? PK.dataOf(e) : tpl ? { type: PK.dataOf(tpl).type || "" } : {};
    var card = el("div", "card pv-edit pv-typed");
    card.setAttribute("data-kind", kind);
    card.appendChild(el("h2", "pv-h", t(isNew ? "e.newKind" : "e.editKind", { kind: t("k." + kind) })));
    var title = textInput("pv-e-title"); title.value = e ? e.title : ""; title.maxLength = PC.LIM.title;
    card.appendChild(labelled(t("e.title"), title));
    var inputs = {};
    if (kind === "wifi") {
      var scanRow = el("div", "pv-row");
      scanRow.appendChild(btn(t("wf.scan"), "act", function () {
        scanDialog(function (text) {
          var w = PK.parseWifiQr(text);
          if (!w) return;
          inputs.ssid.value = w.ssid; inputs.pw.value = w.pw; inputs.sec.value = w.sec; inputs.hidden.checked = !!w.hidden;
          if (!title.value) title.value = w.ssid;
          dirty = true;
        }, function (text) { return PK.parseWifiQr(text) ? "" : t("wf.notWifi"); }, t("wf.scan"), t("wf.read"));
      }));
      card.appendChild(scanRow);
    }
    if (kind === "passport" || kind === "idcard") {
      // PW-K3: the machine-readable lines read on this device
      var mrzRow = el("div", "pv-row");
      mrzRow.appendChild(btn(t("mrz.scan"), "act", function () {
        mrzDialog(function (r) {
          Object.keys(r.data).forEach(function (k) {
            var i = inputs[k];
            if (!i) return;
            i.value = r.data[k];
          });
          if (!title.value) title.value = t("k." + kind) + (r.data.first ? " · " + r.data.first : "");
          dirty = true;
          var c = r.checked;
          toast(t(c.num && c.birth && c.exp ? "mrz.found" : "mrz.partial"));
        });
      }));
      card.appendChild(mrzRow);
    }
    if (kind === "card" && phone() && phone().nfc && phone().nfc() && phone().nfc() !== "none") {
      // PW-K6: the number and expiry read from the card's chip in the
      // Android app (never the CVV: it is not on the chip)
      var nfcRow = el("div", "pv-row");
      nfcRow.appendChild(btn(t("nf.read"), "act", function () {
        var p = phone();
        if (!p || !p.nfcRead) { toast(t("nf.unavailable")); return; }
        p.nfcRead().then(function (c) {
          inputs.num.value = c.num;
          if (c.exp) inputs.exp.value = c.exp;
          if (c.name && !inputs.holder.value) inputs.holder.value = c.name;
          if (!title.value) title.value = PK.BRAND_NAME[PK.brand(c.num)] || t("k.card");
          dirty = true;
          toast(t("nf.done"));
          ["num", "exp"].forEach(function (k) { inputs[k].dispatchEvent(new Event("input")); });
        }, function (err) {
          var code = String(err && err.message || "").replace(/^nfc-/, "");
          if (code === "cancel") return;
          toast(t(code === "off" ? "nf.off" : code === "timeout" ? "nf.timeout" : code === "unavailable" ? "nf.unavailable" : "nf.unread"));
        });
      }));
      card.appendChild(nfcRow);
    }
    if (kind === "ssh") {
      var genRow = el("div", "pv-row"), genMsg = el("p", "hint"); genMsg.hidden = true;
      genRow.appendChild(btn(t("sh.gen"), "act", function () {
        (inputs.priv.value.trim() ? confirmDialog(t("sh.gen"), t("sh.replace"), t("d.ok")) : Promise.resolve(true)).then(function (y) {
          if (!y) return;
          makeSshKey(title.value).then(function (k) {
            inputs.priv.value = k.priv; inputs.pub.value = k.pub; inputs.fp.value = k.fp;
            genMsg.className = "hint"; genMsg.textContent = t("sh.genDone"); genMsg.hidden = false; dirty = true;
          }, function () { genMsg.className = "hint err"; genMsg.textContent = t("sh.genFail"); genMsg.hidden = false; });
        });
      }));
      card.appendChild(genRow); card.appendChild(genMsg);
    }
    PK.specOf(kind).forEach(function (s) {
      var i, wrap;
      if (s.t === "country") { i = countrySelect(d[s.k] || (isNew && LANG === "el" ? "GR" : "")); wrap = i; }
      else if (s.t === "opt") {
        i = el("select", "pv-opt");
        var opts = s.k === "sec" ? s.o : [""].concat(s.o);
        opts.forEach(function (v) { var o = el("option", "", optLabel(kind, s.k, v)); o.value = v; i.appendChild(o); });
        wrap = i;
      } else if (s.t === "bool") {
        i = el("input"); i.type = "checkbox"; i.checked = !!d[s.k];
        wrap = el("label", "pv-check"); wrap.appendChild(i); wrap.appendChild(el("span", "", kLabel(kind, s.k)));
      } else if (s.t === "multi") {
        i = el("textarea", "pv-ta mono"); i.rows = 4; i.spellcheck = false;
        i.setAttribute("autocapitalize", "off"); i.setAttribute("autocomplete", "off");
        wrap = s.h ? showableArea(i) : i;
      }
      else if (s.h) { i = secretInput(); wrap = showable(i); }
      else {
        i = textInput();
        if (s.t === "date") i.type = "date";
        if (s.t === "email") { i.type = "email"; i.inputMode = "email"; }
        if (s.t === "tel") { i.type = "tel"; i.inputMode = "tel"; }
        if (s.t === "exp") { i.placeholder = "MM/YY"; i.inputMode = "numeric"; i.maxLength = 7; i.classList.add("mono"); }
        wrap = i;
      }
      if (s.t === "num") { i.inputMode = "numeric"; i.maxLength = 23; }
      i.id = "pv-e-" + s.k;
      var v = d[s.k] || "";
      if (s.t === "exp" && v) v = PK.expShort(v);
      if (s.t === "date") v = PK.normDate(v) || "";
      if (s.t === "opt") v = v || (s.k === "sec" ? "WPA" : "");
      if (s.t !== "country" && s.t !== "bool") i.value = v;
      inputs[s.k] = i;
      if (s.t === "bool") { card.appendChild(wrap); return; }
      var lab = labelled(kLabel(kind, s.k), wrap);
      card.appendChild(lab);
      if (s.t === "date" && d[s.k] && !PK.normDate(d[s.k])) {
        // a date another app wrote in its own way: keep it as text
        i.type = "text"; i.value = d[s.k];
      }
    });
    var numMsg = null, expMsg = null;
    if (kind === "card") {
      numMsg = el("p", "hint"); numMsg.hidden = true;
      inputs.num.closest(".fld").after(numMsg);
      expMsg = el("p", "hint err"); expMsg.hidden = true;
      inputs.exp.closest(".fld").after(expMsg);
      var checkNum = function () {
        var dg = PK.digits(inputs.num.value);
        numMsg.hidden = dg.length < 12;
        if (numMsg.hidden) return;
        var ok = PK.luhn(dg), b = PK.BRAND_NAME[PK.brand(dg)] || "";
        numMsg.className = ok ? "hint" : "hint err";
        numMsg.textContent = ok ? b : t("cc.badNum");
      };
      inputs.num.addEventListener("input", checkNum);
      checkNum();
      var checkExp = function () {
        var v = inputs.exp.value.trim();
        expMsg.hidden = !v || !!PK.parseExp(v);
        expMsg.textContent = expMsg.hidden ? "" : t("cc.badExp");
      };
      inputs.exp.addEventListener("change", checkExp);
    }
    if (kind === "ssh") {
      // the fingerprint of a pasted public key
      inputs.pub.addEventListener("change", function () {
        var was = inputs.pub.value;
        sshFp(was).then(function (fp) { if (fp && inputs.pub.value === was) inputs.fp.value = fp; });
      });
    }
    var urls = null;
    if (PK.URL_KINDS.indexOf(kind) >= 0) {
      urls = el("textarea", "pv-ta"); urls.id = "pv-e-urls"; urls.rows = 1; urls.value = e ? e.urls.join("\n") : "";
      urls.spellcheck = false; urls.setAttribute("autocapitalize", "off");
      card.appendChild(labelled(kind === "card" ? t("cc.urls") : kLabel(kind, "urls"), urls));
    }
    var notes = el("textarea", "pv-ta" + (kind === "note" ? " mono" : "")); notes.id = "pv-e-notes";
    notes.rows = kind === "note" ? 8 : 3; notes.value = e ? e.notes : ""; notes.maxLength = PC.LIM.notes;
    if (kind === "note") { notes.spellcheck = false; notes.setAttribute("autocapitalize", "off"); }
    card.appendChild(labelled(t(kind === "note" ? "note.text" : "e.notes"), notes));
    // PW-K5: encrypted photos (front, back…), files on the orOS disk
    var ph = PK.PHOTO_KINDS.indexOf(kind) >= 0 && photoFs() ? photoEditor(card, e, function () { dirty = true; }) : null;
    var tags = textInput("pv-e-tags"); tags.value = e ? e.tags.join(", ") : "";
    var dl = el("datalist"); dl.id = "pv-taglist";
    PC.allTags(entries()).forEach(function (x) { var o = el("option"); o.value = x; dl.appendChild(o); });
    tags.setAttribute("list", "pv-taglist");
    card.appendChild(labelled(t("e.tags"), tags));
    card.appendChild(dl);
    card.appendChild(el("h3", "pv-sub", t("e.fields")));
    var fl = el("div", "pv-fields");
    card.appendChild(fl);
    var dirty = false;
    function addField(f) { fl.appendChild(fieldRow(f, function () { dirty = true; })); }
    // reserved values of another type (a newer orOS) stay as they are
    var kept = e ? PK.userFields(e).filter(function (f) { return PK.isReserved(f.n) && !(ph && PK.isPhotoField(f.n)); }) : [];
    (e ? PK.visibleFields(e) : tpl ? PK.visibleFields(tpl).map(function (f) { return { n: f.n, v: "", h: f.h }; }) : []).forEach(addField);
    if (isNew && !tpl && kind === "custom") addField(null);
    card.appendChild(btn("+ " + t("e.addField"), "link-btn", function () { addField(null); dirty = true; }));
    var favL = el("label", "pv-check");
    var fav = el("input"); fav.type = "checkbox"; fav.checked = !!(e && e.fav);
    favL.appendChild(fav); favL.appendChild(el("span", "", t("e.fav")));
    card.appendChild(favL);
    var err = el("p", "hint err"); err.setAttribute("role", "alert"); err.hidden = true;
    card.appendChild(err);
    var acts = el("div", "pv-row pv-edit-acts");
    card.addEventListener("input", function () { dirty = true; });
    card.addEventListener("change", function () { dirty = true; });
    acts.appendChild(btn(t("e.cancel"), "act", function () {
      if (!dirty) return leave();
      confirmDialog(t("e.cancel"), t("e.discard"), t("d.ok")).then(function (y) { if (y) leave(); });
    }));
    var saveBtn = btn(t("e.save"), "act primary", function () {
      if (kind === "card" && inputs.exp.value.trim() && !PK.parseExp(inputs.exp.value)) {
        expMsg.hidden = false; expMsg.textContent = t("cc.badExp"); inputs.exp.focus(); return;
      }
      var now = Date.now(), data = {};
      Object.keys(inputs).forEach(function (k) {
        data[k] = inputs[k].type === "checkbox" ? (inputs[k].checked ? "1" : "") : inputs[k].value;
      });
      if (!title.value.trim() && PK.K2.indexOf(kind) >= 0) {
        // an untitled entry is named after its network, own type or kind
        title.value = (kind === "wifi" && data.ssid) || (kind === "custom" && data.type) || t("k." + kind);
      }
      var next = {
        id: e ? e.id : PC.newId(), c: e ? e.c : now, m: Math.max(now, e ? e.m + 1 : 0),
        title: title.value, user: "", pw: "", totp: "", hist: [], notes: notes.value,
        urls: urls ? urls.value.split(/\r?\n/) : [], tags: tags.value.split(","), fav: fav.checked ? 1 : 0, fields: []
      };
      if (e && e.x) next.x = e.x;
      var own = kept.concat(ph ? ph.fields() : []).concat(Array.prototype.map.call(fl.children, function (r) { return r.read(); }));
      var n = PC.normEntry(PK.withData(next, kind, data, own));
      if (!n || (!PK.hasContent(n) && !(ph && ph.fields().length))) { err.textContent = t("e.empty"); err.hidden = false; return; }
      saveBtn.disabled = true;
      // the new photo files first: an entry never names a file that is not there
      (ph ? ph.write() : Promise.resolve()).then(function () {
        return save(function (s) { return PC.upsert(s, n); });
      }, function (x) { err.textContent = t("ph.writeFail"); err.hidden = false; throw x; }).then(function () {
        if (ph) ph.afterSave();
        toast(t("e.saved"));
        view.mode = "view"; view.id = n.id;
        clearForm(); renderOpen();
        nextSave();
      }, function () { saveBtn.disabled = false; });
    });
    acts.appendChild(saveBtn);
    card.appendChild(acts);
    root.appendChild(card);
    function clearForm() {
      Array.prototype.forEach.call(card.querySelectorAll("input, textarea"), function (i) { i.value = ""; });
    }
    function leave() {
      if (ph) ph.cancel();
      clearForm();
      view.mode = e ? "view" : "list"; view.id = e ? e.id : null;
      renderOpen();
      nextSave();
    }
    setTimeout(function () { try { title.focus(); } catch (x) {} }, 0);
  }

  // ---------- 7c. Codes screen, QR (PW-OTP2) ----------
  // Every two-factor code of the vault in one list. Codes are made
  // only for the rows on screen (IntersectionObserver) and only while
  // the vault is open; nothing is kept when the screen goes.
  function fmtCode(c) {
    return c.length === 6 ? c.slice(0, 3) + " " + c.slice(3) : c.length === 8 ? c.slice(0, 4) + " " + c.slice(4) : c;
  }
  function screenTabs() {
    var tabs = el("div", "pv-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", t("tab.label"));
    [["list", "tab.entries"], ["codes", "tab.codes"]].forEach(function (o) {
      var b = btn(t(o[1]), "pv-tab", function () {
        if (view.screen === o[0]) return;
        view.screen = o[0]; view.mode = "list"; view.id = null;
        renderOpen();
        var f = document.querySelector('.pv-tab[data-screen="' + o[0] + '"]'); if (f) f.focus();
      });
      b.setAttribute("role", "tab");
      b.setAttribute("data-screen", o[0]);
      b.setAttribute("aria-selected", view.screen === o[0] ? "true" : "false");
      tabs.appendChild(b);
    });
    return tabs;
  }
  function codeEntries() {
    return entries().map(function (e) { return { e: e, o: e.totp ? PC.parseOtp(e.totp) : { error: "none" } }; })
      .filter(function (x) { return !x.o.error; });
  }
  function renderCodes() {
    var ul = $("pv-codes"), count = $("pv-count");
    if (!ul) return;
    clearInterval(totpTimer); totpTimer = null;
    clear(ul);
    var all = codeEntries();
    if (!all.length) { count.textContent = ""; ul.appendChild(el("li", "pv-empty hint", t("cd.empty"))); return; }
    var list = all.filter(function (x) { return PC.matches(x.e, view.query); }).sort(function (a, b) {
      return (a.e.title || a.e.user || "").toLowerCase().localeCompare((b.e.title || b.e.user || "").toLowerCase());
    });
    count.textContent = (list.length === 1 ? t("cd.count1") : t("cd.count", { n: list.length })) + " · " + t("cd.tap");
    if (!list.length) { ul.appendChild(el("li", "pv-empty hint", t("cd.none"))); return; }
    var rows = [];
    var io = typeof IntersectionObserver === "function" ? new IntersectionObserver(function (es) {
      es.forEach(function (en) { var r = en.target.__row; if (r) { r.visible = en.isIntersecting; if (r.visible) r.tick(Date.now(), true); } });
    }) : null;
    list.forEach(function (x) {
      var e = x.e, o = x.o;
      var li = el("li", "pv-coderow-li");
      var b = btn(null, "pv-item pv-coderow");
      var badge = el("span", "pv-badge", ((e.title || e.user || "?").trim().charAt(0) || "?").toUpperCase());
      badge.setAttribute("aria-hidden", "true");
      b.appendChild(badge);
      var txt = el("span", "pv-item-text");
      txt.appendChild(el("span", "pv-item-title", (e.fav ? "★ " : "") + (e.title || PC.hostOf(e) || t("v.untitled"))));
      if (e.user) txt.appendChild(el("span", "pv-item-sub", e.user));
      b.appendChild(txt);
      var codeBox = el("span", "pv-code-box");
      var code = el("span", "pv-code mono", "··· ···");
      var next = el("span", "pv-code-next hint");
      next.hidden = true;
      codeBox.appendChild(code); codeBox.appendChild(next);
      b.appendChild(codeBox);
      var ring = el("span", "pv-left");
      b.appendChild(ring);
      var row = { visible: !io, step: -1, nextStep: -1, cur: "", nxt: "" };
      row.tick = function (now, force) {
        var sec = Math.floor(now / 1000), step = Math.floor(sec / o.period), left = o.period - sec % o.period;
        ring.textContent = t("v.left", { n: left });
        ring.style.setProperty("--p", String(left / o.period));
        li.classList.toggle("ending", left <= 5);
        if (!row.visible && !force) return;
        if (step !== row.step) {
          row.step = step;
          PC.totp(o, now).then(function (r) {
            if (row.step !== step) return;
            row.cur = r.code; code.textContent = fmtCode(r.code);
            b.setAttribute("aria-label", (e.title || e.user || "") + " " + r.code);
          });
        }
        if (left <= 5) {
          if (row.nextStep !== step) {
            row.nextStep = step;
            PC.totp(o, (step + 1) * o.period * 1000).then(function (r) {
              if (row.nextStep !== step) return;
              row.nxt = r.code; next.textContent = t("cd.next", { code: fmtCode(r.code) }); next.hidden = false;
            });
          }
        } else if (!next.hidden) { next.hidden = true; next.textContent = ""; row.nxt = ""; }
      };
      // In the last 5 seconds a tap copies the next code: it is still
      // valid when it reaches the other app.
      b.addEventListener("click", function () { var v = row.nxt || row.cur; if (v) copySecret(v, true); });
      li.appendChild(b);
      var open = btn("›", "act small pv-code-open", function () { view.screen = "list"; view.mode = "view"; view.id = e.id; renderOpen(); });
      open.setAttribute("aria-label", t("v.open") + " " + (e.title || e.user || ""));
      open.title = t("v.open");
      li.appendChild(open);
      li.__row = row;
      ul.appendChild(li);
      rows.push(row);
      if (io) io.observe(li);
    });
    function tickAll() {
      if (!session || !document.body.contains(ul)) {
        clearInterval(totpTimer); totpTimer = null;
        if (io) io.disconnect();
        rows.forEach(function (r) { r.cur = r.nxt = ""; });
        return;
      }
      var now = Date.now();
      rows.forEach(function (r) { r.tick(now, false); });
    }
    tickAll();
    totpTimer = setInterval(tickAll, 1000);
  }

  // One account's otpauth:// link as a QR code, only after a tap, for
  // moving the account to another app. Drawn on a canvas inside the
  // dialog; closing it (or locking) wipes the canvas.
  var qrLibP = null;
  function loadQrEncoder() {
    if (window.orosQR) return Promise.resolve(window.orosQR);
    if (qrLibP) return qrLibP;
    qrLibP = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "../qr/qr-encode.js";
      sc.onload = function () { if (window.orosQR && window.orosQR.encode) resolve(window.orosQR); else reject(new Error("qr")); };
      sc.onerror = function () { qrLibP = null; reject(new Error("qr")); };
      document.head.appendChild(sc);
    });
    return qrLibP;
  }
  function qrDialog(e) {
    var o = PC.parseOtp(e.totp);
    if (o.error) return;
    var name = e.title || e.user || PC.hostOf(e) || t("v.untitled");
    var d = dialog(t("qr.title", { name: name }));
    d.body.appendChild(el("p", "warn", t("qr.warn")));
    var box = el("div", "pv-qr");
    d.body.appendChild(box);
    var err = d.error();
    var canvas = null;
    d.onClose(function () {
      if (canvas) { var cx = canvas.getContext("2d"); if (cx) cx.clearRect(0, 0, canvas.width, canvas.height); canvas.width = canvas.height = 0; }
      clear(box);
    });
    var go = d.actions(t("qr.close"), t("qr.go"), function (done) {
      var uri = PmOtp.codes([e])[0];
      loadQrEncoder().then(function (Q) {
        if (!session) return done(true);
        var qr = Q.encode(uri ? uri.uri : e.totp, { ecl: "M" });
        var scale = Math.max(3, Math.floor(260 / (qr.size + 8)));
        canvas = el("canvas", "pv-qr-canvas");
        canvas.width = canvas.height = (qr.size + 8) * scale;
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", t("qr.title", { name: name }));
        var cx = canvas.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, canvas.width, canvas.height);
        cx.fillStyle = "#000";
        for (var y = 0; y < qr.size; y++) for (var x = 0; x < qr.size; x++) {
          if (qr.modules[y][x]) cx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
        }
        clear(box); box.appendChild(canvas);
        go.hidden = true;
        done(false);
      }).catch(function () { err(t("qr.fail")); done(false); });
    });
  }

  // ---------- 8. Entry editor ----------
  // pre (new entries only): { title, urls } from a share to the single app.
  // mode "otp" (new entries only): a "2FA only" entry (PW-OTP2); an
  // existing one is recognised by its marker.
  function openEditor(e, presetPw, pre, mode) {
    clearInterval(totpTimer); totpTimer = null;
    view.mode = "edit";
    clear(root);
    var isNew = !e;
    var isOtp = e ? PK.kindOf(e) === "otp" : mode === "otp";
    var card = el("div", "card pv-edit");
    card.appendChild(el("h2", "pv-h", isOtp && isNew ? t("k.otp") : t(isNew ? "e.new" : "e.editing")));
    if (pre && pre.note) card.appendChild(el("p", "hint pv-note", pre.note));
    var title = textInput("pv-e-title"); title.value = e ? e.title : (pre && pre.title) || ""; title.maxLength = PC.LIM.title;
    card.appendChild(labelled(t(isOtp ? "e.issuer" : "e.title"), title));
    var user = textInput("pv-e-user"); user.value = e ? e.user : (pre && pre.user) || ""; user.maxLength = PC.LIM.user;
    card.appendChild(labelled(t(isOtp ? "e.account" : "e.user"), user));
    var pw = secretInput("pv-e-pw"); pw.value = e ? (pre && typeof pre.newPw === "string" ? pre.newPw : e.pw) : (presetPw || ""); pw.maxLength = PC.LIM.pw;
    var pwWrap = labelled(t("e.pw"), showable(pw));
    card.appendChild(pwWrap);
    var gen = el("div", "pv-row pv-gen");
    gen.appendChild(el("span", "hint", t("e.gen") + ":"));
    gen.appendChild(btn(t("e.genPw"), "act small", function () { genInto("pw"); }));
    gen.appendChild(btn(t("e.genPh"), "act small", function () { genInto("ph"); }));
    card.appendChild(gen);
    var genHint = el("p", "hint", t("e.genHint"));
    card.appendChild(genHint);
    var meter = meterBox(); card.appendChild(meter);
    meter.update(pw.value);
    if (isOtp) { pwWrap.hidden = true; gen.hidden = true; genHint.hidden = true; meter.hidden = true; }
    pw.addEventListener("input", function () { meter.update(pw.value); dirty = true; });
    function genInto(kind) {
      var v = app() && app().generate(kind);
      if (!v) return;
      pw.value = v; pw.type = "text";
      var sb = pw.parentNode.querySelector("button");
      if (sb) { sb.textContent = t("hide"); sb.setAttribute("aria-pressed", "true"); }
      meter.update(v); dirty = true;
    }
    var urls = el("textarea", "pv-ta"); urls.id = "pv-e-urls"; urls.rows = 2; urls.value = e ? e.urls.join("\n") : (pre && pre.urls) || "";
    urls.spellcheck = false; urls.setAttribute("autocapitalize", "off");
    card.appendChild(labelled(t("e.urls"), urls));
    var totp = textInput("pv-e-totp"); totp.className = "mono"; totp.value = e ? e.totp : "";
    var totpRowEl = el("div", "pw-row");
    totpRowEl.appendChild(totp);
    totpRowEl.appendChild(btn(t("e.scan"), "act small", function () { scanDialog(function (text) { totp.value = text; dirty = true; checkTotp(); fillFromOtp(); }); }));
    var totpLab = labelled(t("e.totp"), totpRowEl);
    if (isOtp) card.insertBefore(totpLab, pwWrap); else card.appendChild(totpLab);
    // A scanned otpauth:// link fills an empty service / account.
    function fillFromOtp() {
      if (!isOtp) return;
      var o = PC.parseOtp(totp.value.trim());
      if (o.error) return;
      if (!title.value && o.issuer) title.value = o.issuer;
      if (!user.value && o.account) user.value = o.account;
    }
    totp.addEventListener("change", fillFromOtp);
    var totpMsg = el("p", "hint"); totpMsg.hidden = true; card.appendChild(totpMsg);
    function checkTotp() {
      var v = totp.value.trim();
      if (!v) { totpMsg.hidden = true; return true; }
      var o = PC.parseOtp(v);
      totpMsg.hidden = false;
      if (o.error) { totpMsg.className = "hint err"; totpMsg.textContent = t(o.error === "hotp" ? "e.hotp" : "e.badOtp"); return false; }
      totpMsg.className = "hint";
      totpMsg.textContent = "";
      PC.totp(o).then(function (r) { totpMsg.textContent = r.code + " · " + t("v.left", { n: r.left }); });
      return true;
    }
    totp.addEventListener("change", checkTotp);
    if (totp.value) checkTotp();
    var notes = el("textarea", "pv-ta"); notes.id = "pv-e-notes"; notes.rows = 4; notes.value = e ? e.notes : "";
    notes.maxLength = PC.LIM.notes;
    card.appendChild(labelled(t("e.notes"), notes));
    var tags = textInput("pv-e-tags"); tags.value = e ? e.tags.join(", ") : "";
    var dl = el("datalist"); dl.id = "pv-taglist";
    PC.allTags(entries()).forEach(function (x) { var o = el("option"); o.value = x; dl.appendChild(o); });
    tags.setAttribute("list", "pv-taglist");
    card.appendChild(labelled(t("e.tags"), tags));
    card.appendChild(dl);

    card.appendChild(el("h3", "pv-sub", t("e.fields")));
    var fl = el("div", "pv-fields");
    card.appendChild(fl);
    function addField(f) { fl.appendChild(fieldRow(f, function () { dirty = true; })); }
    // Reserved fields (a type marker or values of a newer orOS) are kept
    // as they are and never shown in the editor.
    var kept = e ? e.fields.filter(function (f) { return PK.isReserved(f.n); }) : (isOtp ? [{ h: 0, n: PK.KIND_FIELD, v: "otp" }] : []);
    (e ? e.fields.filter(function (f) { return !PK.isReserved(f.n); }) : []).forEach(addField);
    card.appendChild(btn("+ " + t("e.addField"), "link-btn", function () { addField(null); dirty = true; }));
    var favL = el("label", "pv-check");
    var fav = el("input"); fav.type = "checkbox"; fav.checked = !!(e && e.fav);
    favL.appendChild(fav); favL.appendChild(el("span", "", t("e.fav")));
    card.appendChild(favL);
    var err = el("p", "hint err"); err.setAttribute("role", "alert"); err.hidden = true;
    card.appendChild(err);
    var acts = el("div", "pv-row pv-edit-acts");
    var dirty = !!presetPw || !!(pre && (pre.title || pre.urls || pre.newPw));
    card.addEventListener("input", function () { dirty = true; });
    acts.appendChild(btn(t("e.cancel"), "act", function () {
      if (!dirty) return leave();
      confirmDialog(t("e.cancel"), t("e.discard"), t("d.ok")).then(function (y) { if (y) leave(); });
    }));
    var saveBtn = btn(t("e.save"), "act primary", function () {
      if (!checkTotp()) { err.textContent = t("e.badOtp"); err.hidden = false; totp.focus(); return; }
      if (isOtp && !totp.value.trim()) { err.textContent = t("e.otpNeeded"); err.hidden = false; totp.focus(); return; }
      var now = Date.now();
      var next = {
        id: e ? e.id : PC.newId(), c: e ? e.c : now, m: Math.max(now, e ? e.m + 1 : 0),
        title: title.value, user: user.value, pw: isOtp ? "" : pw.value, notes: notes.value, totp: totp.value.trim(),
        urls: urls.value.split(/\r?\n/), tags: tags.value.split(","), fav: fav.checked ? 1 : 0,
        fields: kept.concat(Array.prototype.map.call(fl.children, function (r) { return r.read(); })), hist: e ? e.hist : []
      };
      if (e && e.x) next.x = e.x;
      next.hist = isOtp ? [] : PC.withHistory(e, next, now);
      var n = PC.normEntry(next);
      if (!n || !(isOtp ? n.totp : (n.title || n.user || n.pw))) { err.textContent = t(isOtp ? "e.otpNeeded" : "e.empty"); err.hidden = false; return; }
      saveBtn.disabled = true;
      save(function (s) { return PC.upsert(s, n); }).then(function () {
        toast(t("e.saved"));
        view.mode = "view"; view.id = n.id;
        clearForm(); renderOpen();
        nextSave();
      }, function () { saveBtn.disabled = false; });
    });
    acts.appendChild(saveBtn);
    card.appendChild(acts);
    root.appendChild(card);
    function clearForm() {
      Array.prototype.forEach.call(card.querySelectorAll("input, textarea"), function (i) { i.value = ""; });
    }
    function leave() {
      clearForm();
      view.mode = e ? "view" : "list"; view.id = e ? e.id : null;
      renderOpen();
      nextSave();
    }
    setTimeout(function () { try { title.focus(); } catch (x) {} }, 0);
  }

  // QR: BarcodeDetector, else the vendored jsQR (Apache-2.0, loaded on
  // demand). The text is handed to the editor only, never stored.
  var jsqrP = null;
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    if (jsqrP) return jsqrP;
    jsqrP = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "../vendor/jsqr/jsQR.js";
      s.onload = function () { if (typeof window.jsQR === "function") resolve(window.jsQR); else reject(new Error("jsqr")); };
      s.onerror = function () { jsqrP = null; reject(new Error("jsqr")); };
      document.head.appendChild(s);
    });
    return jsqrP;
  }
  var detP = null;
  function detector() {
    if (detP) return detP;
    detP = Promise.resolve(null);
    if (typeof window.BarcodeDetector !== "function") return detP;
    var BD = window.BarcodeDetector;
    detP = (typeof BD.getSupportedFormats === "function" ? BD.getSupportedFormats() : Promise.resolve(["qr_code"]))
      .then(function (f) { return f && f.indexOf("qr_code") >= 0 ? new BD({ formats: ["qr_code"] }) : null; })
      .catch(function () { return null; });
    return detP;
  }
  var grab = null;
  function detectIn(src, w, h) {
    return detector().then(function (d) {
      if (d) return d.detect(src).then(function (l) { return (l && l[0] && l[0].rawValue) || ""; }, function () { return ""; });
      return loadJsQR().then(function (jsQR) {
        var k = Math.min(1, 800 / Math.max(w, h, 1));
        if (!grab) grab = document.createElement("canvas");
        grab.width = Math.max(1, Math.round(w * k)); grab.height = Math.max(1, Math.round(h * k));
        var g = grab.getContext("2d", { willReadFrequently: true });
        g.drawImage(src, 0, 0, grab.width, grab.height);
        var px = g.getImageData(0, 0, grab.width, grab.height);
        var r = jsQR(px.data, px.width, px.height, { inversionAttempts: "attemptBoth" });
        g.clearRect(0, 0, grab.width, grab.height);
        return r && r.data ? r.data : "";
      });
    });
  }
  // check(text) → "" when the text is wanted, else the message to show
  // (default: an otpauth://totp/ link for the editor).
  // ---------- PW-K3: read a passport's or ID card's MRZ on the device ----------
  // The picture goes to ../ocrkit.js (Tesseract, vendor/tesseract/, the
  // engine Files and Scanner & PDF download once with the person's yes)
  // and never leaves the device; it is not kept: the canvas is emptied
  // and the engine let go after the reading.
  var ocrP = null;
  function loadOcr() {
    if (window.OrosOcr) return Promise.resolve(window.OrosOcr);
    if (ocrP) return ocrP;
    ocrP = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "../ocrkit.js";
      sc.onload = function () { if (window.OrosOcr && window.OrosOcr.read) resolve(window.OrosOcr); else reject(new Error("ocr")); };
      sc.onerror = function () { ocrP = null; sc.remove(); reject(new Error("ocr")); };
      document.head.appendChild(sc);
    });
    return ocrP;
  }
  function mrzDialog(onData) {
    var d = dialog(t("mrz.title"));
    d.body.appendChild(el("p", "hint", t("mrz.hint")));
    var ask = el("div", "pv-mrz-ask"); ask.hidden = true; d.body.appendChild(ask);
    var v = el("video", "pv-cam"); v.muted = true; v.setAttribute("playsinline", ""); v.hidden = true;
    d.body.appendChild(v);
    var msg = el("p", "hint"); msg.setAttribute("aria-live", "polite"); d.body.appendChild(msg);
    var row = el("div", "pv-row"); d.body.appendChild(row);
    var stream = null, live = false, job = null, K = null, closed = false;
    function stop() {
      live = false;
      if (stream) stream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) {} });
      stream = null; try { v.srcObject = null; } catch (e) {}
      v.hidden = true; cam.textContent = t("scan.camera"); snapBtn.hidden = true;
    }
    function busy(on) { cam.disabled = file.disabled = snapBtn.disabled = on; }
    // a picture (video frame or chosen file) → canvas → text → fields
    function readFrom(src, w, h) {
      if (!w || !h) { msg.textContent = t("mrz.none"); return; }
      var k = Math.min(1, 3000 / Math.max(w, h)), cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
      cv.getContext("2d").drawImage(src, 0, 0, cv.width, cv.height);
      job = { stop: false }; busy(true);
      msg.textContent = t("mrz.reading", { p: 0 });
      function step(p) { if (!closed) msg.textContent = t("mrz.reading", { p: Math.round(p) }); }
      var got = null;
      K.read(cv, { raw: true, job: job, onStep: step }).then(function (r) {
        got = PK.parseMrz((r.raw || "") + "\n" + (r.text || ""));
        if (got || closed) return;
        // only the bottom of the picture, larger: the lines are small on a whole page
        var b = document.createElement("canvas"), y = Math.round(cv.height * 0.55);
        b.width = cv.width; b.height = cv.height - y;
        b.getContext("2d").drawImage(cv, 0, y, cv.width, b.height, 0, 0, b.width, b.height);
        return K.read(b, { raw: true, job: job, onStep: step }).then(function (r2) {
          got = PK.parseMrz((r2.raw || "") + "\n" + (r2.text || ""));
          b.width = b.height = 0;
        });
      }).then(function () {
        wipe(); busy(false);
        if (closed) return;
        if (!got) { msg.textContent = t("mrz.none"); return; }
        d.close();
        onData(got);
      }, function (e) {
        wipe(); busy(false);
        if (closed || (e && e.code === "stop")) return;
        msg.textContent = t(e && e.code === "offline" ? "mrz.offline" : "mrz.fail");
      });
      function wipe() { cv.width = cv.height = 0; job = null; }
    }
    var cam = btn(t("scan.camera"), "act", function () {
      if (live) { stop(); return; }
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { msg.textContent = t("scan.denied"); return; }
      live = true; cam.textContent = t("scan.stop"); picking = true;
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }).then(function (st) {
        picking = false;
        if (!live) { st.getTracks().forEach(function (tr) { tr.stop(); }); return; }
        stream = st; v.srcObject = st; v.hidden = false;
        return v.play().then(function () { msg.textContent = t("mrz.aim"); snapBtn.hidden = false; });
      }).catch(function () { picking = false; stop(); msg.textContent = t("scan.denied"); });
    });
    var snapBtn = btn(t("mrz.snap"), "act primary", function () {
      if (!live || v.readyState < 2) return;
      var w = v.videoWidth, h = v.videoHeight, cv = document.createElement("canvas");
      cv.width = w; cv.height = h; cv.getContext("2d").drawImage(v, 0, 0, w, h);
      stop();
      readFrom(cv, w, h);
      cv.width = cv.height = 0;
    });
    snapBtn.hidden = true;
    var file = btn(t("scan.file"), "act", function () {
      stop();
      pickFile("image/*").then(function (f) {
        if (!f) return;
        var url = URL.createObjectURL(f), img = new Image();
        img.onload = function () { URL.revokeObjectURL(url); readFrom(img, img.naturalWidth, img.naturalHeight); img.src = ""; };
        img.onerror = function () { URL.revokeObjectURL(url); msg.textContent = t("mrz.none"); };
        img.src = url;
      });
    });
    row.appendChild(cam); row.appendChild(snapBtn); row.appendChild(file);
    function ready() { ask.hidden = true; row.hidden = false; }
    // the engine: the device's one yes first (shared with Files and Scanner & PDF)
    row.hidden = true;
    loadOcr().then(function (k) {
      K = k;
      if (K.allowed()) { ready(); return; }
      ask.hidden = false;
      ask.appendChild(el("p", "", t("mrz.ask")));
      ask.appendChild(btn(t("mrz.yes"), "act primary", function () { K.allow(); ready(); }));
    }, function () { msg.textContent = t("mrz.fail"); });
    d.onClose(function () {
      closed = true; stop();
      if (job) job.stop = true;
      if (K && K.release) try { K.release(); } catch (e) {}
    });
    d.actions(t("d.close"));
  }

  function scanDialog(onText, check, titleText, foundText) {
    var d = dialog(titleText || t("scan.title"));
    var v = el("video", "pv-cam"); v.muted = true; v.setAttribute("playsinline", ""); v.hidden = true;
    d.body.appendChild(v);
    var msg = el("p", "hint"); msg.setAttribute("aria-live", "polite"); d.body.appendChild(msg);
    var row = el("div", "pv-row"); d.body.appendChild(row);
    var stream = null, live = false, timer = 0;
    function stop() {
      live = false; clearTimeout(timer);
      if (stream) stream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) {} });
      stream = null; try { v.srcObject = null; } catch (e) {}
      v.hidden = true; cam.textContent = t("scan.camera");
    }
    function found(text) {
      var bad = check ? check(text) : !/^otpauth:\/\/totp\//i.test(text) ? (/^otpauth:\/\/hotp\//i.test(text) ? t("e.hotp") : t("scan.notOtp")) : "";
      if (bad) { msg.textContent = bad; return false; }
      stop();
      onText(text);
      toast(foundText || t("scan.found"));
      d.close();
      return true;
    }
    function loop() {
      if (!live) return;
      if (v.readyState < 2) { timer = setTimeout(loop, 200); return; }
      detectIn(v, v.videoWidth, v.videoHeight).then(function (text) {
        if (!live) return;
        if (text && found(text)) return;
        timer = setTimeout(loop, 200);
      }, function () { if (live) timer = setTimeout(loop, 500); });
    }
    var cam = btn(t("scan.camera"), "act", function () {
      if (live) { stop(); return; }
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { msg.textContent = t("scan.denied"); return; }
      live = true; cam.textContent = t("scan.stop"); picking = true;
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }).then(function (st) {
        picking = false;
        if (!live) { st.getTracks().forEach(function (tr) { tr.stop(); }); return; }
        stream = st; v.srcObject = st; v.hidden = false;
        return v.play().then(function () { msg.textContent = t("scan.aim"); loop(); });
      }).catch(function () { picking = false; stop(); msg.textContent = t("scan.denied"); });
    });
    row.appendChild(cam);
    row.appendChild(btn(t("scan.file"), "act", function () {
      stop();
      pickFile("image/*").then(function (f) {
        if (!f) return;
        var url = URL.createObjectURL(f), img = new Image();
        img.onload = function () {
          detectIn(img, img.naturalWidth, img.naturalHeight).then(function (text) {
            URL.revokeObjectURL(url);
            if (!text) { msg.textContent = t("scan.none"); return; }
            found(text);
          }, function () { URL.revokeObjectURL(url); msg.textContent = t("scan.none"); });
        };
        img.onerror = function () { URL.revokeObjectURL(url); msg.textContent = t("scan.none"); };
        img.src = url;
      });
    }));
    d.onClose(stop);
    d.actions(t("d.close"));
  }

  // ---------- 9. Menu ----------
  function openMenu(anchor) {
    var d = dialog(t("open.menu"));
    var list = el("div", "pv-menu");
    list.setAttribute("role", "menu");
    [["m.check", checkDialog], ["m.trash", trashDialog],
     ["m.import", importDialog], ["m.export", exportDialog], ["m.changePw", changePwDialog],
     ["m.newRk", newRkDialog], ["m.settings", settingsDialog], ["m.delete", deleteVaultDialog],
     ["m.lock", function () { lock(false); toast(t("locked")); }]].concat(phone() ? [["m.autofill", autofillDialog]] : []).concat(bio() ? [["m.bio", bioDialog]] : []).forEach(function (it) {
      var b = btn(t(it[0]), "pv-menu-item" + (it[0] === "m.delete" ? " danger" : ""), function () { d.close(); it[1](); });
      b.setAttribute("role", "menuitem");
      list.appendChild(b);
    });
    d.body.appendChild(list);
    d.actions(t("d.close"));
    var first = list.querySelector("button"); if (first) first.focus();
  }

  // Import: one "Choose file" for every source (import.js detects it;
  // KeePass asks for its password), plus Google Authenticator transfer
  // QR codes (picture, camera or the pasted link, several in a row).
  // Preview → one save → a toast with Undo (newer stamps, sync-safe).
  var SRC_NAMES = { proton: "Proton Pass", "1pux": "1Password (.1pux)", lastpass: "LastPass", dashlane: "Dashlane",
                    nordpass: "NordPass", enpass: "Enpass", apple: "Apple Passwords", aegis: "Aegis", "2fas": "2FAS",
                    gauth: "Google Authenticator", bitwarden: "Bitwarden", keepass: "KeePass", chrome: "Chrome / Edge",
                    firefox: "Firefox", keepassxc: "KeePassXC", keeper: "Keeper", roboform: "RoboForm",
                    zoho: "Zoho Vault", keepassxml: "KeePass (XML)", protonauth: "Proton Authenticator", ente: "Ente Auth",
                    andotp: "andOTP", freeotp: "FreeOTP+", stratum: "Stratum (Authenticator Pro)", lastpassauth: "LastPass Authenticator" };
  var IMPORT_ACCEPT = ".json,.csv,.zip,.1pux,.kdbx,.xml,.2fas,.txt,.pgp,.dash,.aes,.authpro,.bin,application/json,text/csv,text/plain,application/zip";
  var IMPORT_MAX = 50 * 1024 * 1024;
  // KeePass (kdbx.js, 38 KB) only for Import and Export: loaded on
  // demand, not at the first open.
  var kdbxP = null;
  function loadKdbx() {
    if (window.Kdbx) return Promise.resolve(window.Kdbx);
    if (kdbxP) return kdbxP;
    kdbxP = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "kdbx.js";
      sc.onload = function () {
        var KX = window.Kdbx;
        if (!KX) { kdbxP = null; reject(new Error("kdbx")); return; }
        if (typeof KX.setArgon2Loader === "function") KX.setArgon2Loader(function () { return PV.loadArgon2(); });
        resolve(KX);
      };
      sc.onerror = function () { kdbxP = null; reject(new Error("kdbx")); };
      document.head.appendChild(sc);
    });
    return kdbxP;
  }
  function importDialog() {
    var OI = window.OrosPasswordsImport, K = window.OrosImportKit;
    var d = dialog(t("imp.title"));
    d.body.appendChild(el("p", "hint", t("imp.text")));
    d.body.appendChild(el("p", "hint", t("imp.sources")));
    d.body.appendChild(el("p", "hint", t("imp.otpApps")));
    // KeePass: its password and key file, shown once a .kdbx is chosen;
    // an encrypted Bitwarden / Aegis / 2FAS file: its password only
    var kx = el("div", "pv-kx"); kx.hidden = true;
    var kpw = secretInput(null, "off");
    var kpwBox = labelled(t("imp.kdbxPw"), showable(kpw));
    kx.appendChild(kpwBox);
    var keyFile = null, kdbxBytes = null, locked = null;
    var kfRow = el("div", "pv-row");
    var kfName = el("span", "hint", t("imp.keyNone"));
    kfRow.appendChild(btn(t("imp.keyPick"), "act small", function () {
      pickFile("").then(function (f) {
        if (!f) return;
        return f.arrayBuffer().then(function (b) { keyFile = new Uint8Array(b); kfName.textContent = f.name; });
      });
    }));
    kfRow.appendChild(kfName);
    var kfLabel = el("span", "fld-label", t("imp.keyFile"));
    kx.appendChild(kfLabel);
    kx.appendChild(kfRow);
    d.body.appendChild(kx);
    // Google Authenticator "Transfer accounts" QR codes
    var qr = el("div", "pv-imp-qr");
    qr.appendChild(el("span", "fld-label", t("imp.ga")));
    qr.appendChild(el("p", "hint", t("imp.gaHint")));
    var qrRow = el("div", "pv-row");
    qrRow.appendChild(btn(t("scan.file"), "act small", function () {
      pickFile("image/*").then(function (f) {
        if (!f) return;
        var url = URL.createObjectURL(f), img = new Image();
        function fail() { URL.revokeObjectURL(url); err(t("scan.none")); }
        img.onload = function () {
          detectIn(img, img.naturalWidth, img.naturalHeight).then(function (text) {
            URL.revokeObjectURL(url); img.src = "";
            if (!text) { err(t("scan.none")); return; }
            fromText(text);
          }, fail);
        };
        img.onerror = fail;
        img.src = url;
      });
    }));
    qrRow.appendChild(btn(t("scan.camera"), "act small", function () {
      scanDialog(fromText, function (text) { return /^otpauth(-migration)?:\/\//i.test(text) ? "" : t("scan.notOtp"); });
    }));
    qr.appendChild(qrRow);
    var link = secretInput(null, "off"); link.placeholder = "otpauth-migration://offline?data=…";
    var linkRow = el("div", "pw-row");
    linkRow.appendChild(link);
    linkRow.appendChild(btn(t("imp.read"), "act small", function () {
      var v = link.value.trim(); link.value = "";
      if (v) fromText(v);
    }));
    qr.appendChild(labelled(t("imp.link"), linkRow));
    d.body.appendChild(qr);
    var status = el("div", "pv-imp-sum"); status.setAttribute("aria-live", "polite"); d.body.appendChild(status);
    var warn = el("p", "warn"); warn.hidden = true; d.body.appendChild(warn);
    var err = d.error();
    var res = null;                // what was read so far (QR batches add up)
    function forget() {
      if (kdbxBytes) { kdbxBytes.fill(0); kdbxBytes = null; }
      if (keyFile) { keyFile.fill(0); keyFile = null; }
      if (locked && locked.data && locked.data.bytes) locked.data.bytes.fill(0);   // andOTP / Stratum files
      locked = null;
      res = null;
    }
    d.onClose(forget);
    // a scanned / pasted otpauth(-migration) link, or the pasted text of
    // an export file (when the phone's file picker hands over nothing)
    function fromText(text) {
      var v = String(text).trim();
      if (/^otpauth(-migration)?:\/\//i.test(v)) { take(OI.parseText(v)); return; }
      if (!/^[\[{]/.test(v) && !/[\r\n]/.test(v)) { err(t("scan.notOtp")); return; }
      var r = OI.parseText(v, "pasted");
      v = null;
      if (r && (r.locked || r.kdbx)) {
        if (r.kdbx) { err(t("err.format")); return; }
        askPassword(r);
        return;
      }
      take(r);
    }
    function askPassword(r) {
      res = null; locked = r;
      kpwBox.firstChild.textContent = t("imp.filePw");
      kfLabel.hidden = kfRow.hidden = true;
      kx.hidden = false; qr.hidden = true;
      go.textContent = t("imp.open");
      err("");
      try { kpw.focus(); } catch (e) {}
    }
    function take(r) {
      if (!r || r.error) { err(errText(new Error(r ? r.error : "format"))); return; }
      err("");
      // QR batches add up; another file starts over
      var qrSrc = function (x) { return !!x && (x.source === "gauth" || x.source === "otpauth"); };
      res = qrSrc(res) && qrSrc(r) ? OI.mergeResults(res, r) : r;
      preview();
    }
    function line(text, cls) { status.appendChild(el("p", cls || "hint", text)); }
    function preview() {
      clear(status);
      if (!res) return;
      var pv = OI.apply(snap || PC.emptySnap(), res, { now: Date.now() });
      line(t("imp.from", { s: SRC_NAMES[res.source] || t(res.source === "otpauth" ? "imp.src.otp" : res.source === "otplist" ? "imp.src.list" : "imp.src.csv") }));
      var kinds = [];
      ["login", "note", "card", "identity", "alias", "other"].forEach(function (k) {
        if (res.types[k]) kinds.push(t((res.types[k] === 1 ? "imp.k1." : "imp.k.") + k, { n: res.types[k] }));
      });
      if (res.codes.length) kinds.push(t(res.codes.length === 1 ? "imp.k1.code" : "imp.k.code", { n: res.codes.length }));
      if (kinds.length) line(t("imp.found", { list: kinds.join(", ") }));
      line(t("imp.summary", { n: pv.added, d: pv.duplicates, s: res.skipped || 0 }));
      if (res.codes.length) line(t("imp.codes", { a: pv.attached, c: pv.codesNew }));
      if (res.unsupported) line(t("imp.unsupported", { u: res.unsupported }));
      if (res.trashed) line(t("imp.trash", { r: res.trashed }));
      if (res.attachments) line(t("imp.attach", { a: res.attachments }));
      if (res.recycled) line(t("imp.recycle", { r: res.recycled }));
      if (res.batch && res.batch.size > 1) line(t("imp.batch", { i: (res.batches || [res.batch]).length, n: res.batch.size }));
      warn.hidden = !res.plain;
      warn.textContent = res.plain ? t(res.source === "gauth" || res.source === "otpauth" ? "imp.deleteQr" : "imp.delete") : "";
      var total = pv.added + pv.codesNew + pv.attached;
      kx.hidden = true;
      go.textContent = t("imp.go", { n: total });
      go.disabled = !total;
    }
    var go = d.actions(t("d.cancel"), t("imp.pick"), function (done) {
      if (res && !kdbxBytes && !locked) {
        var r = res, info = null, n = 0;
        save(function (s) {
          var o = OI.apply(s, r, { now: Date.now() });
          info = o.undo; n = o.added + o.codesNew + o.attached;
          return o.snap;
        }).then(function () {
          done(true);
          var msg = t("imp.done", { n: n }) + (r.plain ? " " + t(r.source === "gauth" || r.source === "otpauth" ? "imp.deleteQr" : "imp.delete") : "");
          if (app() && n) app().undoToast(msg, t("v.undo"), function () {
            var u = info; info = null;
            if (u) save(function (s) { return OI.undo(s, u, Date.now()); }).then(noop, noop);
          });
          else toast(msg);
        }, function () { done(false); });
        return;
      }
      if (locked) {
        status.textContent = t("imp.reading");
        var lk = locked, pw = kpw.value;
        go.disabled = true;
        OI.unlock(lk, pw, Date.now()).then(function (r) {
          kpw.value = ""; locked = null; status.textContent = "";
          go.disabled = false;
          take(r);
          done(false);
        }).catch(function (e) {
          status.textContent = ""; go.disabled = false; err(errText(e)); done(false);
          try { kpw.focus(); kpw.select(); } catch (x) {}
        });
        pw = null;
        return;
      }
      if (kdbxBytes) {
        status.textContent = t("imp.reading");
        var b = kdbxBytes;
        loadKdbx().then(function (KX) { return KX.read(b, { password: kpw.value, keyFile: keyFile }); }).then(function (r) {
          kpw.value = ""; b.fill(0); kdbxBytes = null;
          if (keyFile) { keyFile.fill(0); keyFile = null; }
          take(OI.fromEntries("keepass", r));
          done(false);
        }).catch(function (e) { status.textContent = ""; err(errText(e)); done(false); });
        return;
      }
      pickFile(IMPORT_ACCEPT).then(function (f) {
        if (!f) return done(false);
        status.textContent = t("imp.reading");
        var x = null;
        return K.readFile(f, IMPORT_MAX).then(function (got) {
          x = got;
          return loadKdbx().then(function () { return OI.parse(x); });   // wipes the bytes once read (not a .kdbx); KeePass XML needs kdbx.js
        }).then(function (r) {
          status.textContent = "";
          if (r && (r.kdbx || r.locked)) {
            res = null;
            if (r.kdbx) { kdbxBytes = x.bytes; locked = null; } else locked = r;
            x = null;
            kpwBox.firstChild.textContent = t(r.kdbx ? "imp.kdbxPw" : "imp.filePw");
            kfLabel.hidden = kfRow.hidden = !r.kdbx;
            kx.hidden = false; qr.hidden = true;
            go.textContent = t("imp.open");
            done(false);
            try { kpw.focus(); } catch (e) {}
            return;
          }
          x = null;
          take(r);
          done(false);
        });
      }).catch(function (e) { status.textContent = ""; err(errText(e)); done(false); });
    });
  }

  function verifyMaster(pw) {
    var V = vaultOf(session.kid);
    return PV.unlock(V, session.kid, pw).then(function () { return true; });
  }

  function exportDialog() {
    var d = dialog(t("exp.title"));
    var kind = "kdbx";
    var opts = el("div", "pv-radios");
    [["kdbx", "exp.kdbx"], ["bw", "exp.bw"], ["aegis", "exp.aegis"], ["2fas", "exp.2fas"]].forEach(function (o, i) {
      var l = el("label", "pv-check");
      var r = el("input"); r.type = "radio"; r.name = "pv-exp"; r.value = o[0]; r.checked = i === 0;
      r.addEventListener("change", function () {
        kind = o[0];
        var pwKind = kind === "kdbx" || kind === "aegis", plain = kind === "bw" || kind === "2fas";
        kx.hidden = !pwKind; bw.hidden = !plain;
        kxLabel.textContent = t(kind === "aegis" ? "exp.otpPw" : "exp.kdbxPw");
        kxHint.textContent = t(kind === "aegis" ? "exp.aegisHint" : "exp.kdbxHint");
        bwWarn.textContent = t(kind === "2fas" ? "exp.warn2fas" : "exp.warn");
      });
      l.appendChild(r); l.appendChild(el("span", "", t(o[1])));
      opts.appendChild(l);
    });
    d.body.appendChild(opts);
    var kx = el("div");
    var p1 = secretInput(null, "new-password"), p2 = secretInput(null, "new-password");
    var p1Lab = labelled(t("exp.kdbxPw"), showable(p1));
    var kxLabel = p1Lab.querySelector("span") || p1Lab.firstChild;
    kx.appendChild(p1Lab);
    kx.appendChild(labelled(t("create.pw2"), p2));
    var kxHint = el("p", "hint", t("exp.kdbxHint"));
    kx.appendChild(kxHint);
    d.body.appendChild(kx);
    var bw = el("div"); bw.hidden = true;
    var bwWarn = el("p", "warn", t("exp.warn"));
    bw.appendChild(bwWarn);
    var ackL = el("label", "pv-check"), ack = el("input"); ack.type = "checkbox";
    ackL.appendChild(ack); ackL.appendChild(el("span", "", t("exp.ack")));
    bw.appendChild(ackL);
    d.body.appendChild(bw);
    var master = secretInput(null, "current-password");
    d.body.appendChild(labelled(t("exp.master"), showable(master)));
    var err = d.error();
    var go = d.actions(t("d.cancel"), t("exp.go"), function (done) {
      var otpOnly = kind === "aegis" || kind === "2fas";
      if (otpOnly && !PmOtp.codes(entries()).length) { err(t("exp.noCodes")); return done(false); }
      if (kind === "kdbx" || kind === "aegis") {
        if (p1.value.length < 8) { err(t("create.short", { n: 8 })); return done(false); }
        if (p1.value !== p2.value) { err(t("create.mismatch")); return done(false); }
      } else if (!ack.checked) { err(t("exp.ack")); return done(false); }
      go.textContent = t("exp.busy");
      var list = entries().slice();
      var stamp = new Date().toISOString().slice(0, 10);
      verifyMaster(master.value).then(function () {
        master.value = "";
        if (kind === "bw") {
          return saveFile(new Blob([PC.toBitwarden(list)], { type: "application/json" }),
                          "oros-passwords-" + stamp + ".json", "application/json", "json");
        }
        if (kind === "2fas") {
          return saveFile(new Blob([PmOtp.to2fas(list)], { type: "application/json" }),
                          "oros-2fa-" + stamp + ".2fas", "application/json", "2fas");
        }
        if (kind === "aegis") {
          return PmOtp.toAegis(list, p1.value, { scrypt: window.OrosPasswordsImport.scrypt }).then(function (text) {
            p1.value = p2.value = "";
            return saveFile(new Blob([text], { type: "application/json" }),
                            "oros-2fa-aegis-" + stamp + ".json", "application/json", "json");
          });
        }
        return loadKdbx().then(function (KX) { return KX.write(list, p1.value); }).then(function (bytes) {
          p1.value = p2.value = "";
          return saveFile(new Blob([bytes], { type: "application/octet-stream" }),
                          "oros-passwords-" + stamp + ".kdbx", "application/octet-stream", "kdbx");
        });
      }).then(function (r) {
        if (r && r.ok) toast(otpOnly ? t("exp.doneCodes", { n: PmOtp.codes(list).length }) : t("exp.done", { n: list.length }));
        done(true);
      }).catch(function (e) {
        go.textContent = t("exp.go");
        err(e && e.message === "wrong-password" ? t("lock.wrong") : errText(e));
        done(false);
      });
    });
  }

  function changePwDialog() {
    var d = dialog(t("cpw.title"));
    var cur = secretInput(null, "current-password"), p1 = secretInput(null, "new-password"), p2 = secretInput(null, "new-password");
    d.body.appendChild(labelled(t("cpw.cur"), showable(cur)));
    d.body.appendChild(labelled(t("cpw.new"), showable(p1)));
    var meter = meterBox(); d.body.appendChild(meter);
    p1.addEventListener("input", function () { meter.update(p1.value); });
    d.body.appendChild(labelled(t("cpw.again"), p2));
    d.body.appendChild(el("p", "hint", t("cpw.note")));
    var err = d.error();
    d.actions(t("d.cancel"), t("cpw.go"), function (done) {
      var problem = masterProblem(p1.value, p2.value);
      if (problem) { err(problem); return done(false); }
      var k = session.kid;
      PV.rewrap(vaultOf(k), k, { password: cur.value }, p1.value).then(function (r) {
        return enqueue(function () {
          var next = PV.withVault(readStored(), k, r.vault);
          writeStored(next); slice = next; markDirty();
        });
      }).then(function () {
        cur.value = p1.value = p2.value = "";
        bioTyped(k);
        done(true); toast(t("cpw.done"));
      }).catch(function (e) {
        err(e && e.message === "wrong-password" ? t("lock.wrong") : errText(e));
        done(false);
      });
    });
  }

  function newRkDialog() {
    var d = dialog(t("nrk.title"));
    d.body.appendChild(el("p", "hint", t("nrk.text")));
    var cur = secretInput(null, "current-password");
    d.body.appendChild(labelled(t("exp.master"), showable(cur)));
    var err = d.error();
    d.actions(t("d.cancel"), t("d.ok"), function (done) {
      var k = session.kid;
      PV.newRecovery(vaultOf(k), k, cur.value).then(function (r) {
        return enqueue(function () {
          var next = PV.withVault(readStored(), k, r.vault);
          writeStored(next); slice = next; markDirty();
        }).then(function () { cur.value = ""; bioTyped(k); done(true); showRecovery(r.recovery); });
      }).catch(function (e) {
        err(e && e.message === "wrong-password" ? t("lock.wrong") : errText(e));
        done(false);
      });
    });
  }

  function settingsDialog() {
    var d = dialog(t("set.title"));
    var pr = prefs();
    var sel = el("select");
    [1, 2, 5, 15, 30, 60].forEach(function (n) { var o = el("option", "", t("set.min", { n: n })); o.value = String(n); sel.appendChild(o); });
    sel.value = String(pr.lock || 5);
    d.body.appendChild(labelled(t("set.after"), sel));
    var hl = el("label", "pv-check"), hc = el("input"); hc.type = "checkbox"; hc.checked = !!pr.lockHide;
    hl.appendChild(hc); hl.appendChild(el("span", "", t("set.hide")));
    d.body.appendChild(hl);
    d.body.appendChild(el("p", "hint", t("set.clip")));
    // PW-K4: expiry dates for Calendar and Today, this device only
    var dl = el("label", "pv-check"), dc = el("input"); dc.type = "checkbox"; dc.checked = dueOn(); dc.id = "pv-set-due";
    dl.appendChild(dc); dl.appendChild(el("span", "", t("set.due")));
    d.body.appendChild(dl);
    d.body.appendChild(el("p", "hint", t("set.dueHint")));
    dc.addEventListener("change", function () { dueSet(dc.checked); if (dc.checked) toast(t("set.dueOn")); });
    // PW-K8: the breach check, this device only
    var bl = el("label", "pv-check"), bc = el("input"); bc.type = "checkbox"; bc.checked = hibpOn(); bc.id = "pv-set-hibp";
    bl.appendChild(bc); bl.appendChild(el("span", "", t("set.hibp")));
    d.body.appendChild(bl);
    d.body.appendChild(el("p", "hint", t("set.hibpHint")));
    bc.addEventListener("change", function () { hibpSet(bc.checked); });
    sel.addEventListener("change", function () { if (app()) app().setLockPrefs(parseInt(sel.value, 10), hc.checked ? 1 : 0); });
    hc.addEventListener("change", function () { if (app()) app().setLockPrefs(parseInt(sel.value, 10), hc.checked ? 1 : 0); });
    d.actions(t("d.close"));
  }

  // ---------- 9a. Expiry reminders in Calendar and Today (PW-K4) ----------
  // Off by default. On (this device only): while the vault is open,
  // after unlock, every change and every sync, pmdue.js writes the
  // device-local oros-passwords-due (entry id, kind, expiry date; never
  // a title or a number; never a sync slice). Off removes it. The key
  // being there is the setting.
  var DUE_KEY = "oros-passwords-due", dueTimer = null, dueLibP = null;
  function dueOn() { try { return localStorage.getItem(DUE_KEY) !== null; } catch (e) { return false; } }
  function loadDue() {
    if (window.OrosPassDue) return Promise.resolve(window.OrosPassDue);
    if (dueLibP) return dueLibP;
    dueLibP = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "pmdue.js";
      sc.onload = function () { if (window.OrosPassDue) resolve(window.OrosPassDue); else reject(new Error("due")); };
      sc.onerror = function () { dueLibP = null; sc.remove(); reject(new Error("due")); };
      document.head.appendChild(sc);
    });
    return dueLibP;
  }
  function dueWrite() {
    if (!session || !snap) return Promise.resolve();
    var list = entries();
    return loadDue().then(function (D) {
      if (!session) return;
      try { localStorage.setItem(DUE_KEY, JSON.stringify(D.rowsOf(list, PK, Date.now()))); } catch (e) {}
    }, function () {});
  }
  function dueSoon() {
    if (!dueOn()) return;
    clearTimeout(dueTimer);
    dueTimer = setTimeout(dueWrite, 1000);
  }
  function dueSet(on) {
    clearTimeout(dueTimer);
    if (!on) { try { localStorage.removeItem(DUE_KEY); } catch (e) {} return; }
    try { if (!dueOn()) localStorage.setItem(DUE_KEY, JSON.stringify({ v: 1, at: Date.now(), rows: [] })); } catch (e) {}
    dueWrite();
  }

  // ---------- 9a2. Trash (PW-K7) ----------
  // A deleted entry waits 30 days in the trash (pmcore moveToTrash: it
  // syncs like an edit), then becomes a tomb. The sweep runs only after a
  // settle (the vault merged with the cloud). Its photos' files go with it;
  // photo files no entry names and that have been on this device for 30
  // days go too (a file that arrived before its entry stays).
  var sweptPhotos = false;
  function trashSweep() {
    if (!session || !snap) return;
    var due = PC.trashDue(snap);
    var files = [];
    snap.e.forEach(function (e) { if (due.indexOf(e.id) >= 0) PK.photosOf(e).forEach(function (p) { files.push(p.path); }); });
    var p = due.length ? save(function (s) { due.forEach(function (id) { s = PC.remove(s, id); }); return s; }) : Promise.resolve();
    p.then(function () {
      var fs = photoFs();
      if (!fs) return;
      files.forEach(function (f) { Promise.resolve().then(function () { return fs.rm(f); }).catch(noop); });
      if (!sweptPhotos) { sweptPhotos = true; photoGc(fs); }
    }, noop);
  }
  function photoGc(fs) {
    if (!snap || typeof fs.ls !== "function" || typeof fs.stat !== "function") return;
    var named = {};
    snap.e.forEach(function (e) { PK.photosOf(e).forEach(function (p) { named[p.id] = 1; }); });
    var limit = Date.now() - PC.TRASH_DAYS * 86400000;
    Promise.resolve().then(function () { return fs.ls(PK.PHOTO_DIR); }).then(function (list) {
      (list || []).forEach(function (it) {
        var m = /^([0-9a-f]{16})\.enc$/.exec(it && !it.dir ? it.name : "");
        if (!m || named[m[1]]) return;
        var path = PK.PHOTO_DIR + "/" + it.name;
        fs.stat(path).then(function (st) {
          if (st && st.mtime && st.mtime < limit && snap && !snap.e.some(function (e) {
            return PK.photosOf(e).some(function (p) { return p.id === m[1]; });
          })) return fs.rm(path);
        }).catch(noop);
      });
    }).catch(noop);
  }
  function trashDialog() {
    var d = dialog(t("tr.title"));
    function draw() {
      clear(d.body);
      var list = snap ? PC.trashed(snap.e) : [];
      d.body.appendChild(el("p", "hint", t("tr.hint", { n: PC.TRASH_DAYS })));
      if (!list.length) { d.body.appendChild(el("p", "pv-empty hint", t("tr.empty"))); return; }
      var ul = el("ul", "pv-list pv-trash");
      list.forEach(function (e) {
        var li = el("li", "pv-trash-item"), kind = PK.kindOf(e);
        var txt = el("div", "pv-item-text");
        txt.appendChild(el("span", "pv-item-title", (KIND_ICON[kind] ? KIND_ICON[kind] + " " : "") + (e.title || PC.hostOf(e) || t("v.untitled"))));
        txt.appendChild(el("span", "pv-item-sub", t("tr.when", { d: fmtDate(PC.trashedAt(e)), g: fmtDate(PC.trashedAt(e) + PC.TRASH_DAYS * 86400000) })));
        li.appendChild(txt);
        var acts = el("div", "pv-row");
        acts.appendChild(btn(t("tr.restore"), "act", function () {
          save(function (s) { return PC.restore(s, e.id); }).then(function () { toast(t("tr.restored")); draw(); }, noop);
        }));
        acts.appendChild(btn(t("tr.now"), "act danger", function () {
          confirmDialog(t("tr.now"), t("tr.nowConfirm", { t: e.title || t("v.untitled") }), t("d.delete")).then(function (yes) {
            if (yes) forget([e]).then(draw, noop);
          });
        }));
        li.appendChild(acts);
        ul.appendChild(li);
      });
      d.body.appendChild(ul);
      var all = btn(t("tr.emptyAll"), "act danger", function () {
        confirmDialog(t("tr.emptyAll"), t("tr.emptyConfirm", { n: list.length }), t("d.delete")).then(function (yes) {
          if (yes) forget(list).then(draw, noop);
        });
      });
      d.body.appendChild(all);
    }
    // for good: tombs on every device, the photos' files too
    function forget(list) {
      var files = [];
      list.forEach(function (e) { PK.photosOf(e).forEach(function (p) { files.push(p.path); }); });
      return save(function (s) { list.forEach(function (e) { s = PC.remove(s, e.id); }); return s; }).then(function () {
        var fs = photoFs();
        if (fs) files.forEach(function (f) { Promise.resolve().then(function () { return fs.rm(f); }).catch(noop); });
        toast(t("tr.gone"));
      });
    }
    draw();
    d.actions(t("d.close"));
  }

  // ---------- 9a3. Breach check (PW-K8) ----------
  // Off by default, this device only (the key being there is the setting).
  // Have I Been Pwned's range API with k-anonymity: only the first 5 hex
  // characters of a password's SHA-1 leave the device, with padding; the
  // match happens here. Results live in memory until Lock.
  var HIBP_KEY = "oros-passwords-hibp", HIBP_URL = "https://api.pwnedpasswords.com/range/";
  var pwned = {}, pwnRange = {};
  function hibpOn() { try { return localStorage.getItem(HIBP_KEY) === "1"; } catch (e) { return false; } }
  function hibpSet(on) {
    try { if (on) localStorage.setItem(HIBP_KEY, "1"); else localStorage.removeItem(HIBP_KEY); } catch (e) {}
    if (!on) { pwned = {}; pwnRange = {}; }
  }
  function sha1Hex(text) {
    return crypto.subtle.digest("SHA-1", new TextEncoder().encode(text)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("").toUpperCase();
    });
  }
  function hibpRange(prefix) {
    if (pwnRange[prefix]) return pwnRange[prefix];
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : null;
    var p = fetch(HIBP_URL + prefix, { headers: { "Add-Padding": "true" }, credentials: "omit", referrerPolicy: "no-referrer",
                                        cache: "no-store", signal: ctl ? ctl.signal : undefined }).then(function (r) {
      if (!r.ok) throw new Error("hibp");
      return r.text();
    }).then(function (txt) {
      clearTimeout(timer);
      var map = {};
      String(txt).split(/\r?\n/).forEach(function (l) {
        var m = /^([0-9A-F]{35}):(\d+)$/.exec(l.trim());
        if (m && +m[2] > 0) map[m[1]] = +m[2];
      });
      return map;
    }, function (e) { clearTimeout(timer); delete pwnRange[prefix]; throw e; });
    pwnRange[prefix] = p;
    return p;
  }
  // → Promise<number of times seen in breaches> (0 = not found)
  function pwnCount(pw) {
    return sha1Hex(pw).then(function (h) {
      return hibpRange(h.slice(0, 5)).then(function (map) { return map[h.slice(5)] || 0; });
    });
  }
  // Every login password once (3 at a time) → pwned[pw] = count
  function pwnCheckAll(list, onStep) {
    var pws = [];
    list.forEach(function (e) { if (e.pw && pwned[e.pw] === undefined && pws.indexOf(e.pw) < 0) pws.push(e.pw); });
    var i = 0, failed = 0, done = 0;
    function next() {
      if (i >= pws.length || !session) return Promise.resolve();
      var pw = pws[i++];
      return pwnCount(pw).then(function (n) { pwned[pw] = n; }, function () { failed++; }).then(function () {
        done++; if (onStep) onStep(done, pws.length);
        return next();
      });
    }
    return Promise.all([next(), next(), next()]).then(function () { return failed; });
  }

  // ---------- 9a4. Security check (PW-K9) ----------
  // One screen with what needs attention: breached (when the check is on),
  // reused, weak, sites without https, and cards / documents that expire.
  // PW-YEAR (study Wave E): once a year Today says "Time for the yearly
  // password check" (passwords/today.js) and the morning notice carries
  // it. Device-local oros-passwords-checked { v: 1, at }: set when the
  // vault is first unlocked here (the year starts then) and each time
  // the Security check is opened. Holds a time only, nothing of the vault.
  var CHECKED_KEY = "oros-passwords-checked", wantCheck = false;
  function checkedAt() {
    try { var o = JSON.parse(localStorage.getItem(CHECKED_KEY) || "null"); return o && typeof o.at === "number" ? o.at : 0; } catch (e) { return 0; }
  }
  function markChecked() { try { localStorage.setItem(CHECKED_KEY, JSON.stringify({ v: 1, at: Date.now() })); } catch (e) {} }
  function yearStart() { if (!checkedAt()) markChecked(); }
  function checkDialog() {
    markChecked();
    var d = dialog(t("ck.title"));
    var busy = false;
    function section(key, list, why) {
      var box = el("section", "pv-check-sec");
      var h = el("h3", "pv-check-h", t("ck." + key) + " · " + list.length);
      box.setAttribute("data-k", key);
      box.appendChild(h);
      if (!list.length) { box.appendChild(el("p", "hint", t("ck.none"))); return box; }
      box.appendChild(el("p", "hint", t("ck." + key + "Hint")));
      var ul = el("ul", "pv-list");
      list.slice(0, 50).forEach(function (e) {
        var li = el("li"), b = btn(null, "pv-item");
        var txt = el("span", "pv-item-text");
        txt.appendChild(el("span", "pv-item-title", e.title || PC.hostOf(e) || t("v.untitled")));
        var sub = why ? why(e) : [e.user, PC.hostOf(e)].filter(Boolean).join(" · ");
        if (sub) txt.appendChild(el("span", "pv-item-sub", sub));
        b.appendChild(txt);
        b.addEventListener("click", function () { d.close(); view.mode = "view"; view.id = e.id; renderOpen(); });
        li.appendChild(b); ul.appendChild(li);
      });
      box.appendChild(ul);
      if (list.length > 50) box.appendChild(el("p", "hint", t("ck.more", { n: list.length - 50 })));
      return box;
    }
    function draw() {
      clear(d.body);
      var all = entries(), now = Date.now(), re = PC.reused(all);
      var logins = all.filter(function (e) { return !!e.pw; });
      var weak = logins.filter(isWeak);
      var reused = logins.filter(function (e) { return re[e.id]; });
      var http = all.filter(function (e) { return e.urls.some(function (u) { return /^http:\/\//i.test(u) && !/^http:\/\/(localhost|127\.|192\.168\.|10\.)/i.test(u); }); });
      var exp = all.filter(function (e) { return PK.status(e, now); });
      var on = hibpOn(), breached = on ? logins.filter(function (e) { return pwned[e.pw] > 0; }) : [];
      var unchecked = on ? logins.filter(function (e) { return pwned[e.pw] === undefined; }).length : 0;
      var issues = (on ? breached.length : 0) + reused.length + weak.length + http.length + exp.length;
      var sum = el("p", "pv-check-sum" + (issues ? " warnf" : ""), issues ? t("ck.sum", { n: issues }) : t("ck.allGood"));
      d.body.appendChild(sum);
      var bx = el("section", "pv-check-sec"); bx.setAttribute("data-k", "pwned");
      if (!on) {
        bx.appendChild(el("h3", "pv-check-h", t("ck.pwned")));
        bx.appendChild(el("p", "hint", t("ck.pwnedOff")));
        bx.appendChild(btn(t("ck.turnOn"), "act", function () { hibpSet(true); run(); }));
        d.body.appendChild(bx);
      } else {
        var s0 = section("pwned", breached, function (e) { return t("ck.seen", { n: pwned[e.pw].toLocaleString() }); });
        if (unchecked) s0.appendChild(el("p", "hint", t("ck.unchecked", { n: unchecked })));
        if (!busy) s0.appendChild(btn(t("ck.again"), "act", function () { pwned = {}; run(); }));
        d.body.appendChild(s0);
      }
      d.body.appendChild(section("reused", reused));
      d.body.appendChild(section("weak", weak));
      d.body.appendChild(section("http", http, function (e) { return e.urls.filter(function (u) { return /^http:\/\//i.test(u); })[0]; }));
      d.body.appendChild(section("exp", exp, function (e) { return t("st." + PK.status(e, now)); }));
    }
    var msg = el("p", "hint pv-check-busy");
    function run() {
      if (busy || !hibpOn()) return;
      busy = true;
      draw();
      d.body.insertBefore(msg, d.body.firstChild);
      msg.textContent = t("ck.checking", { n: 0, m: "…" });
      pwnCheckAll(entries(), function (n, m) { msg.textContent = t("ck.checking", { n: n, m: m }); }).then(function (failed) {
        busy = false;
        draw();
        if (failed) toast(t("ck.offline"));
      });
    }
    draw();
    d.actions(t("d.close"));
    if (hibpOn()) run();
  }

  // ---------- 9b. Autofill on this phone (PW-AF2) ----------
  // Only inside the orOS Android app (phone bridge). While the vault is
  // open and the person turned it on (this device only), the lists of
  // passwords/afindex.js are sealed with the app's Keystore keys and
  // handed over: after unlock and after every change, 2 s apart. The
  // switch is in the app's device-local options (passwords.js prefs.af).
  var afTimer = null, afBusy = false;
  function phone() {
    // The orOS app, or the single app "orOS Passwords" (afAvailable, v10).
    try {
      var p = window.parent && window.parent !== window ? window.parent.orosPhone : null;
      return p && p.afSend && (p.afAvailable ? p.afAvailable() : p.available && p.available()) ? p : null;
    }
    catch (e) { return null; }
  }
  function afOn() { return !!(app() && app().prefs().af); }
  function afSet(on) { if (app() && app().setAutofill) app().setAutofill(on); }
  var afLibP = null;
  function loadAfIndex() {          // autofill on the phone, or a login to save
    if (window.PmAfIndex) return Promise.resolve(window.PmAfIndex);
    if (afLibP) return afLibP;
    afLibP = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "afindex.js";
      sc.onload = function () { if (window.PmAfIndex) resolve(window.PmAfIndex); else reject(new Error("af")); };
      sc.onerror = function () { afLibP = null; reject(new Error("af")); };
      document.head.appendChild(sc);
    });
    return afLibP;
  }
  // PW-AF3: a login from the add-on or the phone, handed over by the
  // shell (window.__orosPwSave, memory only). It opens in the editor,
  // as a new entry or as a new password for the entry of the same site
  // and user name; nothing is stored until the person presses Save.
  function queueSave(x) {
    loadAfIndex().then(function (AFX) {
      var it = AFX.saveItem(x, PC.LIM);
      if (!it) return;
      for (var i = 0; i < saveQ.length; i++) if (saveQ[i].site === it.site && saveQ[i].user === it.user) { saveQ.splice(i, 1); break; }
      if (saveQ.length >= 10) saveQ.shift();
      saveQ.push(it);
      if (!session) { toast(t("save.unlock", { site: it.host })); return; }
      nextSave();
    }, function () {});
  }
  function nextSave() {
    if (!session || view.mode === "edit" || !saveQ.length) return;
    var it = saveQ.shift();
    loadAfIndex().then(function (AFX) {
      if (!session || view.mode === "edit") { saveQ.unshift(it); return; }
      var f = AFX.findSave(entries(), it, PK);
      if (f && f.same) { toast(t("save.same", { site: it.host })); nextSave(); return; }
      if (f) openEditor(f.entry, null, { newPw: it.pw, note: t("save.update", { site: it.host }) });
      else openEditor(null, it.pw, { title: it.title, urls: it.site, user: it.user, note: t("save.new", { site: it.host }) });
    }, function () { saveQ.unshift(it); });
  }

  function afSoon() {
    if (!afOn() || !phone()) return;
    clearTimeout(afTimer);
    afTimer = setTimeout(afPush, 2000);
  }
  function afPush() {
    var p = phone();
    if (!p || !afOn() || !session || !snap || afBusy) return;
    var keys = p.afKeys();
    if (!keys) { p.afAskKeys(); return; }        // the answer calls afSoon() again (afWatch)
    var s = session, entries = PC.normSnap(snap).e;
    afBusy = true;
    loadAfIndex().then(function (AFX) { return AFX.sealBoth(entries, PK, PC, keys); }).then(function (sealed) {
      afBusy = false;
      if (session === s && afOn()) p.afSend(sealed);
    }, function () { afBusy = false; });
  }
  var afWatchOff = null;
  function afWatch() {
    var p = phone();
    if (!p || afWatchOff) return;
    // New keys (first time, or orOS Passwords took over or went away,
    // PW-AF6): seal again for them.
    var had = p.afKeys() && p.afKeys().idx;
    afWatchOff = p.onChange(function () {
      var now = p.afKeys() && p.afKeys().idx;
      if (now && now !== had) afSoon();
      had = now;
    });
  }
  function autofillDialog() {
    var p = phone();
    if (!p) return;
    afWatch();
    var d = dialog(t("af.title"));
    d.body.appendChild(el("p", "hint", t("af.text")));
    var l = el("label", "pv-check"), c = el("input"); c.type = "checkbox"; c.checked = afOn();
    l.appendChild(c); l.appendChild(el("span", "", t("af.on")));
    d.body.appendChild(l);
    var st = el("p", "hint pv-af-state"); st.setAttribute("role", "status");
    var go = btn(t("af.svc.go"), "", function () { p.afSettings(); });
    d.body.appendChild(st);
    d.body.appendChild(go);
    d.body.appendChild(el("p", "hint", t("af.apps")));
    function show() {
      var info = p.afInfo() || {};
      var lines = [];
      if (c.checked) {
        if (info.err) lines.push(t("af.err", { e: info.err }));
        else if (!p.afKeys() && !info.stored) lines.push(t("af.wait"));
        else lines.push(info.at ? t("af.at", { d: fmtDate(info.at) }) : t("af.never"));
        if (info.via === "pass") lines.push(t("af.pass"), info.svc ? t("af.pass.yes") : t("af.pass.no"));
        else lines.push(info.svc ? t("af.svc.yes") : t("af.svc.no"));
      }
      st.textContent = lines.join(" · ");
      go.hidden = !c.checked || !!info.svc;
    }
    c.addEventListener("change", function () {
      afSet(c.checked);
      if (c.checked) { p.afAskKeys(); afSoon(); }
      else { clearTimeout(afTimer); p.afClear(); toast(t("af.offDone")); }
      show();
    });
    var off = p.onChange(show);
    d.onClose(off);
    p.refresh();
    // On already, but this page has no keys yet (a new start of the app):
    // ask now, so the dialog does not wait for the next vault change.
    if (c.checked && !p.afKeys()) { p.afAskKeys(); afSoon(); }
    show();
    d.actions(t("d.close"));
  }

  // ---------- 9c. Unlock with fingerprint or face (PW-BIO) ----------
  // Inside the orOS Android app and the single app "orOS Passwords"
  // (phone.js orosPhone.bio). The vault key is kept on this device
  // wrapped with a secret the app holds in its Keystore and gives back
  // only after the person's fingerprint or face (pmcrypto.js section 7);
  // the record is in this device's storage only (BIO_KEY, never synced).
  // The master password stays: it turns this on, it is asked every
  // 14 days and once after it changed, and it always works.
  var BIO_KEY = "oros-passwords-bio";
  function bio() {
    try {
      var p = window.parent && window.parent !== window ? window.parent.orosPhone : null;
      return p && p.bio && p.bio.available() ? p : null;
    } catch (e) { return null; }
  }
  function bioRec() {
    try { return PV.bioNorm(JSON.parse(localStorage.getItem(BIO_KEY) || "null")); } catch (e) { return null; }
  }
  function bioStore(r) {
    try { if (r) localStorage.setItem(BIO_KEY, JSON.stringify(r)); else localStorage.removeItem(BIO_KEY); } catch (e) {}
  }
  // The app knows a secret for this vault, and the record can open it.
  function bioReady(k) {
    var p = bio(), info = p && p.bio.info();
    return !!(info && info.can === "ok" && info.kids.indexOf(k) >= 0 && PV.bioCheck(bioRec(), vaultOf(k), k, Date.now()) === "ok");
  }
  function bioOff(k) {
    var p = bio();
    bioStore(null);
    if (p && k) p.bio.clear(k);
  }
  // Errors that end fingerprint unlock on this phone remove the record.
  function bioFail(e, k, show) {
    var code = (e && e.message || "").replace(/^bio-/, "");
    if (code === "cancel") return;
    if (code === "invalidated" || code === "none" || code === "wrong") { bioOff(k); show(t(code === "invalidated" ? "bio.err.invalidated" : "bio.err.none")); return; }
    show(t(code === "lockout" ? "bio.err.lockout" : code === "timeout" ? "bio.err.timeout" : "bio.err.failed"));
  }
  // The master password opened the vault: the 14 days and the password
  // version count from now.
  function bioTyped(k) {
    var r = bioRec();
    if (r && r.kid === k) bioStore(PV.bioTyped(r, vaultOf(k), Date.now()));
    else if (r) bioStore(null);                  // another vault: that copy is useless
  }
  // The lock screen's part: the button, or why the password is asked.
  function bioLockBox(box, k, onSession, showErr) {
    var p = bio();
    var why = p ? PV.bioCheck(bioRec(), vaultOf(k), k, Date.now()) : "none";
    function fill() {
      clear(box);
      if (!bio()) return;
      if (why === "days" || why === "changed") { box.appendChild(el("p", "hint", t("bio." + why))); return; }
      if (!bioReady(k)) return;
      var b = btn(t("bio.unlock"), "act primary wide pv-bio", function () {
        b.disabled = true;
        bio().bio.open(k).then(function (d64) {
          var d = PV.unb64(d64);
          b.textContent = t("lock.busy");
          return PV.bioUnlock(bioRec(), k, d);
        }).then(function (s) {
          var r = bioRec();
          if (r) { r.at = Date.now(); bioStore(r); }
          onSession(s);
        }, function (e) {
          b.disabled = false; b.textContent = t("bio.unlock");
          bioFail(e, k, showErr);
          fill();
        });
      });
      box.appendChild(b);
    }
    fill();
    if (p && !p.bio.info()) p.bio.refresh();
    var off = p ? p.onChange(function () { if (!document.body.contains(box)) { off(); return; } if (!box.querySelector("button:disabled")) fill(); }) : null;
  }
  function bioDialog() {
    var p = bio();
    if (!p || !session) return;
    var k = session.kid;
    var d = dialog(t("bio.title"));
    d.body.appendChild(el("p", "hint", t("bio.text")));
    var st = el("p", "hint"); st.setAttribute("role", "status");
    d.body.appendChild(st);
    var form = el("div");
    var pw = secretInput(null, "current-password");
    form.appendChild(labelled(t("bio.pw"), showable(pw)));
    form.appendChild(el("p", "hint", t("bio.pwHint")));
    var on = btn(t("bio.on"), "act primary");
    form.appendChild(on);
    d.body.appendChild(form);
    var offB = btn(t("bio.off"), "act danger");
    d.body.appendChild(offB);
    var err = d.error();
    function show() {
      var info = p.bio.info(), r = bioRec(), has = !!(r && r.kid === k && info && info.kids.indexOf(k) >= 0);
      st.textContent = !info ? t(slow ? "bio.update" : "bio.wait") : info.can !== "ok" ? t("bio.can." + info.can) : has ? t("bio.isOn", { d: fmtDate(r.at) }) : "";
      form.hidden = !info || info.can !== "ok" || has;
      offB.hidden = !r && !(info && info.kids.indexOf(k) >= 0);
    }
    pw.addEventListener("keydown", function (e) { if (e.key === "Enter") on.click(); });
    // One tap: the phone's prompt opens at once (it needs the tap), the
    // master password is checked with the secret it gives back.
    on.addEventListener("click", function () {
      if (!pw.value) { pw.focus(); return; }
      if (!session || session.kid !== k) return;
      var V = vaultOf(k), secret = pw.value;
      on.disabled = true; err("");
      p.bio.seal(k).then(function (d64) {
        on.textContent = t("lock.busy");
        return PV.bioEnable(V, k, secret, PV.unb64(d64));
      }).then(function (r) {
        secret = null; pw.value = "";
        bioStore(r);
        on.disabled = false; on.textContent = t("bio.on");
        toast(t("bio.doneOn"));
        p.bio.refresh();
        show();
      }, function (e) {
        secret = null;
        on.disabled = false; on.textContent = t("bio.on");
        if (e && e.message === "wrong-password") { p.bio.clear(k); err(t("lock.wrong")); pw.select(); return; }
        bioFail(e, k, err);
        show();
      });
    });
    offB.addEventListener("click", function () { bioOff(k); toast(t("bio.doneOff")); p.bio.refresh(); show(); });
    var off = p.onChange(show);
    // An app from before PW-BIO never answers: say so instead of waiting.
    var slow = false, slowT = setTimeout(function () { slow = true; show(); }, 4000);
    d.onClose(function () { off(); clearTimeout(slowT); pw.value = ""; });
    p.bio.refresh();
    show();
    d.actions(t("d.close"));
  }

  function deleteVaultDialog() {
    var d = dialog(t("del.title"));
    d.body.appendChild(el("p", "warn", t("del.text")));
    var cur = secretInput(null, "current-password");
    d.body.appendChild(labelled(t("exp.master"), showable(cur)));
    var err = d.error();
    var go = d.actions(t("d.cancel"), t("del.go"), function (done) {
      var k = session.kid;
      verifyMaster(cur.value).then(function () {
        cur.value = "";
        return enqueue(function () {
          var next = PV.withGone(readStored(), k);
          writeStored(next); slice = next; markDirty();
        });
      }).then(function () { done(true); dueSet(false); try { localStorage.removeItem(CHECKED_KEY); } catch (e) {} lock(false); toast(t("del.done")); })
        .catch(function (e) { err(e && e.message === "wrong-password" ? t("lock.wrong") : errText(e)); done(false); });
    });
    go.classList.add("danger");
  }

  // ---------- 10. Dialog + file helpers ----------
  var openDialogs = [];
  function closeDialogs() { openDialogs.slice().forEach(function (d) { try { d.close(); } catch (e) {} }); }
  // dialog(title) → { body, error(), actions(cancel, ok, onOk(done)), close(), onClose(fn) }
  function dialog(title, opts) {
    var d = el("dialog", "pv-dlg");
    d.setAttribute("aria-label", title);
    d.appendChild(el("h2", "pv-dlg-title", title));
    var body = el("div", "pv-dlg-body"); d.appendChild(body);
    var foot = el("div", "pv-dlg-actions"); d.appendChild(foot);
    var closers = [];
    var api = {
      body: body,
      close: function () { if (d.open) d.close(); },
      onClose: function (fn) { closers.push(fn); },
      error: function () {
        var p = el("p", "hint err"); p.setAttribute("role", "alert"); p.hidden = true; body.appendChild(p);
        return function (msg) { p.textContent = msg; p.hidden = !msg; };
      },
      actions: function (cancelLabel, okLabel, onOk) {
        clear(foot);
        if (cancelLabel) foot.appendChild(btn(cancelLabel, "act", function () { api.close(); }));
        if (!okLabel) return null;
        var ok = btn(okLabel, "act primary", function () {
          if (!onOk) { api.close(); return; }
          ok.disabled = true;
          onOk(function (closeIt) { ok.disabled = false; if (closeIt) api.close(); });
        });
        foot.appendChild(ok);
        body.addEventListener("keydown", function (e) {
          if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox" && e.target.type !== "radio" && !ok.disabled) {
            e.preventDefault(); ok.click();
          }
        });
        return ok;
      }
    };
    if (opts && opts.modal) d.addEventListener("cancel", function (e) { e.preventDefault(); });
    d.addEventListener("close", function () {
      // Wipe what was typed before the node goes.
      Array.prototype.forEach.call(d.querySelectorAll("input"), function (i) {
        if (i.type !== "checkbox" && i.type !== "radio") i.value = "";
      });
      closers.forEach(function (fn) { try { fn(); } catch (e) {} });
      openDialogs = openDialogs.filter(function (x) { return x !== api; });
      setTimeout(function () { d.remove(); }, 0);
    });
    document.body.appendChild(d);
    openDialogs.push(api);
    d.showModal();
    return api;
  }
  function confirmDialog(title, text, okLabel) {
    return new Promise(function (resolve) {
      var d = dialog(title), answered = false;
      d.body.appendChild(el("p", "", text));
      var ok = d.actions(t("d.cancel"), okLabel, function (done) { answered = true; resolve(true); done(true); });
      if (okLabel === t("d.delete")) ok.classList.add("danger");
      d.onClose(function () { if (!answered) resolve(false); });
      ok.focus();
    });
  }

  function dialogHost() {
    try { if (window.parent && window.parent !== window && window.parent.orosDialog) return window.parent.orosDialog; } catch (e) {}
    return null;
  }
  function pickFile(accept) {
    picking = true;
    var host = dialogHost();
    var p;
    if (host && typeof host.openFile === "function") p = host.openFile(accept);
    else p = new Promise(function (resolve) {
      var i = el("input"); i.type = "file"; if (accept) i.accept = accept; i.hidden = true;
      i.addEventListener("change", function () { resolve(i.files && i.files[0] || null); i.remove(); });
      i.addEventListener("cancel", function () { resolve(null); i.remove(); });
      document.body.appendChild(i);
      i.click();
    });
    return p.then(function (f) { picking = false; touch(); return f; }, function () { picking = false; return null; });
  }
  function saveFile(blob, name, mime, ext) {
    picking = true;
    var host = dialogHost();
    var p;
    if (host && typeof host.saveFile === "function") {
      var types = [{ description: ext.toUpperCase(), accept: {} }];
      types[0].accept[mime] = ["." + ext];
      p = host.saveFile({ blob: blob, filename: name, mime: mime, types: types });
    } else {
      var a = el("a"); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      p = Promise.resolve({ ok: true });
    }
    return p.then(function (r) { picking = false; touch(); return r; }, function (e) { picking = false; throw e; });
  }

  // ---------- 11. Boot ----------
  var PmApp = {
    // Called by passwords.js when the Vault tab is shown or left.
    show: function () { if (root) { root.hidden = false; touch(); render(); } },
    hide: function () { if (root) root.hidden = true; },
    lock: function () { lock(false); },
    isOpen: function () { return !!session; },
    // A generated password goes into a new entry (unlocks first if needed).
    addWithPassword: function (pw) {
      if (session) { openEditor(null, pw); return; }
      pending = { password: pw };
    },
    // Single app (solo.js): a NEW entry, prefilled with a shared link's
    // title and address (unlocks first if needed; saved only on Save).
    // Leaves an entry being edited alone.
    addEntry: function (x) {
      x = x && typeof x === "object" ? x : {};
      var ti = typeof x.title === "string" ? x.title.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, PC.LIM.title) : "";
      var u = "";
      try { var url = new URL(String(x.url || "")); if (url.protocol === "https:" || url.protocol === "http:") u = url.href.slice(0, 2048); } catch (e) { u = ""; }
      var pre = { password: "", title: ti, urls: u };
      if (session) { if (view.mode !== "edit") openEditor(null, "", pre); return; }
      pending = pre;
    },
    // PW-AF3: a login to save, from the browser add-on or the phone
    // (passwords.js takes it from the shell). Saved only on Save.
    saveLogin: function (x) { queueSave(x); },
    // PW-YEAR: Today's yearly line opens the Security check (unlocks first)
    openCheck: function () {
      if (session) { checkDialog(); return; }
      wantCheck = true;
    },
    label: function () { return t("tab"); }
  };
  window.PmApp = PmApp;

  function boot() {
    root = $("vault");
    if (!root || !PV || !PC || !P) return;
    slice = readStored();
    registerSync();
    ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (ev) {
      document.addEventListener(ev, touch, { passive: true, capture: true });
    });
    lockTimer = setInterval(checkIdle, 10000);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden" && session && prefs().lockHide && !picking) lock(true);
    });
    window.addEventListener("focus", function () { if (clip.pending && clip.waitFocus) clearClip(false); });
    window.addEventListener("pagehide", function () { lock(false); });
  }
  boot();
})();
