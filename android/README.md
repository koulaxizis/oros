# orOS Android app

The Android package of orOS (`online.useoros.twa`): the installed web app
in a Trusted Web Activity, plus native code that shows orOS Contacts and
Calendar in the phone's own Contacts, dialer and Calendar
(BR-PHONE in `OROS_BIBLE.md`). It replaces the PWABuilder package and
uses the same package name and signing key, so it installs as an update.

## Build

GitHub Actions (`.github/workflows/android.yml`) builds it on every
change: open the run, download the `oros-android` artifact.

- `app-oros-debug.apk`: own id (`.debug`), opens with an address bar and has
  no phone bridge (a debug key cannot pass `assetlinks.json`). Proves the
  build only.
- `app-oros-release.apk` / `app-oros-release.aab`: signed when the repository has
  the secrets `OROS_KEYSTORE_BASE64`, `OROS_KEYSTORE_PASSWORD`,
  `OROS_KEY_ALIAS`, `OROS_KEY_PASSWORD` (the PWABuilder signing key).
  The APK is for installing on a phone, the AAB for Google Play.

Locally (Android SDK, JDK 17, Gradle 8.11+):

```
node android/tools/gen.js        # manifest + resources from manifest.webmanifest
gradle -p android assembleDebug
```

orOS Drive on the phone (DRIVE-A) joins the orOS flavour only when
`app/libs/orosdrive.aar` (its Go core) exists; without it the app builds
without the Drive screen (F-Droid, a plain checkout). android.yml builds it
from the koulaxizis/oros-drive commit it pins; locally (Go 1.24, Android NDK):

```
cd ../oros-drive
go install golang.org/x/mobile/cmd/gomobile golang.org/x/mobile/cmd/gobind
gomobile bind -target=android/arm64,android/arm,android/amd64 -androidapi 24 -javapkg online.useoros.drive \
  -o ../oros/android/app/libs/orosdrive.aar ./mobile
```

## Screen recording (QS-REC-1)

Chrome on Android cannot share the screen with a page, so orOS Quick
settings' Screen recording opens `intent://start[?mic=1]#Intent;scheme=oros-rec`
(`ScreenRecordActivity`): a running recording stops; otherwise the
microphone permission when orOS asks for the microphone, Android's own
consent screen, then `ScreenRecordService` (foreground service, type
mediaProjection|microphone) records an MP4 into the phone's Movies › orOS
with a notification that has Stop. The bridge state's `rec` says the app
can record (and whether it does). The orOS app only; single apps remove
both.

## orOS Gate with orOS closed (GATE-PHONE)

Settings › orOS Gate › "Keep the Gate open on this phone while orOS is
closed" (off by default) keeps a hidden orOS for Claude: the page
announces a one-time n over the bridge (`{t:"gate-host", op:"want", n}`)
and opens `intent://on?n=<n>#Intent;scheme=oros-gate` inside the tap
(`GateHostActivity`, because Android 12+ starts a foreground service only
from the app's own screen), then sends the sync sign-in
(`{op:"on", b, n}`, sealed with a Keystore key until the hidden orOS took
it). `GateHostService` (foreground service, type specialUse, process
`:gate`, WebView folder `app_webview_gate`) opens
`https://useoros.online/?gate-host=<nonce>` with the user agent token
`orOSGateHost/1` and answers `/__oros/gate-host` as orOS Portable's
launcher does. Off (the switch or the notification's Stop) erases its
WebView folder, the sealed sign-in and the key. The orOS app only, Android
9+; single apps remove all of it. GP-2: `GateHostReceiver` starts it again
after a reboot or an update and checks every 15 minutes that it still
answers (10 quiet minutes: started again, or a notification "orOS Gate
stopped" asks for a tap); `intent://battery#Intent;scheme=oros-gate`
asks Android to let the app run without battery limits.
GP-3: the same hidden orOS can also run for Settings › Notifications
"Notifications with orOS closed (this phone)" (`op` `on`/`off` carry
`what: "gate" | "notify"`; off without `what` stops both and erases). Its
notices come as `GET /__oros/notify` and `GateHostReceiver` shows them on
channel `gate-host-note`, never while orOS is on screen or twice for a
reminder the phone already rings.
OROS_BIBLE.md Part VI "GATE-PHONE".

## Files nearby (ΑΥΤ-7 NEAR-A)

`NearbyActivity` + `Nearby` speak LocalSend v2 (the same protocol as orOS
Bridge 0.20, DESIGN decision 27 there) while the screen is open: multicast
discovery on 224.0.0.167:53317 (Wi-Fi multicast lock), a small HTTP server
on 53317 for receiving (private IPv4 peers only, every transfer asked
first, no answer in 60 s = no, files to Downloads › orOS Nearby, SHA-256
checked when given), and sending over http or https (https only to the
certificate whose SHA-256 is the announced fingerprint). Opened by
Transfer › Nearby (`intent://open#Intent;scheme=oros-near;…`, bridge state
`near`) or Android's share menu. No service: nothing listens when the
screen is closed. The orOS app only.

## Passwords autofill (PW-AF2)

The orOS app is also an Android autofill service (`OrosAutofillService`,
chosen in Android Settings › Passwords › Autofill service). orOS
Passwords hands it two lists sealed with this phone's Keystore keys
(`AfVault`, over the phone bridge, v8); a suggestion is filled only
after the fingerprint, face or screen lock (`AfAuthActivity`). Rules
(`AfMatch`) follow the browser add-on's `extension/pmfill.js`. Single
apps leave the service out. Bible Part IV "Phone autofill".
Saving (PW-AF3): with autofill on, forms with a password field carry
a `SaveInfo`; a login the person saves is sealed with a third Keystore
key (`oros-af-save`, AES-GCM), kept at most a day and handed to the
page over the bridge (`af-save`), which shows it in the Passwords
editor; nothing is stored in the vault without Save there.

## Single apps (wave 7)

The same project also builds every orOS single app (SOLO-1) as its
own package, listed in `android/solo-apps.json` (app id →
package). Each is a product flavour: `oros` is the orOS app itself
(`online.useoros.twa`, unchanged), the others start at
`https://useoros.online/<id>/solo.html`, carry that app's name, icon,
shortcuts, share target and file types, and only catch links under
`/<id>/`. They leave out the phone bridge (no orOS account, no
Contacts, Calendar or Health Connect permissions, no reminders or
orOS widgets); the code is compiled in but never reached.

Each single app has its own home-screen widget (`SoloWidget`): its
icon (opens the app) and up to three of its icon shortcuts from
`solo.js` (EN/EL labels), each opening `/<id>/solo.html?do=<word>`.
No data is kept in the widget.

`node android/tools/gen.js` writes each overlay to `app/solo-gen/<id>/`
(git-ignored) from `/<id>/manifest.webmanifest` and `icons/solo/`.
Gradle tasks are per flavour (`assembleOrosRelease`,
`bundleNotesRelease`, …); CI uploads `oros-android` (orOS) and
`oros-single-apps` (one folder per app). Every package needs its
statement in `.well-known/assetlinks.json` (upload key, plus Play's
App signing key once the app is on Play).

To add an app: a line in `solo-apps.json` (the app must be in
`solo.js` APPS), its statement in `assetlinks.json`, a Play listing.

## Google Play

Play re-signs the app with its own key: add the "App signing key
certificate" SHA-256 from Play Console to `.well-known/assetlinks.json`
next to the upload key, or the app opens with an address bar and the
phone bridge stays off.
