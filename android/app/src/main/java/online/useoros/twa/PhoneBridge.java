package online.useoros.twa;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.nfc.NfcAdapter;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.CalendarContract;
import android.provider.ContactsContract;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsService;
import androidx.browser.customtabs.CustomTabsSession;

import com.google.androidbrowserhelper.trusted.QualityEnforcer;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * BR-PHONE v1: the native end of the orOS phone bridge (web end:
 * phone.js in the shell).
 *
 * After the page finishes loading, the app asks Chrome to validate
 * the "use_as_origin" relation (assetlinks.json) and opens a
 * postMessage channel to https://useoros.online. The page then sends
 * full snapshots of its Contacts and Calendar rows (already decrypted
 * by the page; no key ever reaches this side), and the writers mirror
 * them into the "orOS" account. v2: edits made on the phone in that
 * account go back to the page as {t:"changes"}. v3: reminders
 * (Reminders). v4: the Today summary for the home-screen widget
 * (Widgets). v5: Health Connect (HealthBridge). v7: the Calendar and
 * To-Do widgets, and tasks ticked on the To-Do widget back to the
 * page as {t:"ticks"} (AgendaWidgets). v8: Passwords autofill (PW-AF2,
 * AfVault): the page asks for two Keystore public keys and hands over
 * its sealed fill lists; this side never sees the vault or its key.
 * v9: Passwords unlock with fingerprint or face (PW-BIO, BioVault,
 * BioActivity), also in the single app "orOS Passwords": there the
 * port belongs to its top page (solo.js), which relays only
 * {t:"pw-bio"}, and this side takes nothing else either.
 * v13 (PW-AF6): with orOS Passwords installed, the orOS app's own
 * autofill is off and af-keys / af-index / clear af go to orOS
 * Passwords (AfFeed): the page seals for orOS Passwords' keys, this
 * side only passes ciphertext on; af carries via:"pass".
 * v14 (PW-CLIP): Passwords copies secrets through the app
 * ({t:"clip"}, Clip), marked sensitive and cleared after 30 s by the
 * app itself; state and af-state carry clip:true. Also in orOS
 * Passwords. The text is never logged.
 * v15 (PW-K6): Passwords reads a contactless card's number and expiry
 * ({t:"nfc", op:"want", n} then a tap opens NfcActivity, which answers
 * {t:"nfc", op:"card"|"fail", n, …}); state and af-state carry
 * nfc: ok | off | none. Also in orOS Passwords. Never logged.
 */
public class PhoneBridge {
    private static final String TAG = "orOS/PhoneBridge";
    static final Uri ORIGIN = Uri.parse("https://useoros.online");
    static final String PREFS = "oros-phone";
    private static final int MAX_MESSAGE = 32 * 1024 * 1024;
    private static final int MAX_ITEMS = 20000;
    /** The page shows this when the person turned a kind off in Settings › Accounts › orOS. */
    static final String SYNC_OFF = "sync is off in Android Settings › Accounts › orOS";

    /** The orOS app itself: every part of the bridge. */
    static final boolean FULL = "oros".equals(BuildConfig.FLAVOR);
    /** Fingerprint unlock for Passwords: the orOS app and "orOS Passwords". */
    static final boolean BIO = FULL || "passwords".equals(BuildConfig.FLAVOR);

    static final String[] CONTACTS_PERMS = {Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS};
    static final String[] CALENDAR_PERMS = {Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR};

    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    /** Autofill key creation (RSA 3072, seconds on some phones) runs
     *  here, so state answers and the settings link never wait on it. */
    private final ExecutorService keyIo = Executors.newSingleThreadExecutor();
    private final Callback callback = new Callback();

    @Nullable private KeptTwaLauncher launcher;
    @Nullable private CustomTabsSession session;
    private boolean validated;
    private int retries;
    private boolean channelReady;
    private boolean channelAsked;   // a channel was requested for the current page
    // Phone changes sent and not yet answered ("what:ref" → row text).
    // The page applies each change once, so a row is sent again only
    // when it changed since, or on a new channel. io thread only.
    private final java.util.Map<String, String> inFlight = new java.util.HashMap<>();
    // Whether orOS is on screen, from the page's {t:"seen"} (sent on
    // every visibility change and every 15 s while visible).
    private static volatile boolean seenVisible;
    private static volatile long seenAt;

    /** orOS is on screen now: reminders are left to the page. */
    static boolean pageOnScreen() {
        return seenVisible && System.currentTimeMillis() - seenAt < 45000;
    }

    PhoneBridge(Context context) {
        app = context.getApplicationContext();
    }

    static final String DIAG_KEY = "diag-trail";

    /** orOS Drive for Android (DRIVE-APP, online.useoros.drive): its own
     *  app since wave 5; this app only opens it (or its download). */
    static final String DRIVE_APP = "online.useoros.drive";

    /** Whether the orOS Drive app is installed (named in <queries>). */
    static boolean hasDrive(Context c) {
        try {
            c.getPackageManager().getPackageInfo(DRIVE_APP, 0);
            return true;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    /** Diagnostic builds (workflow input "diag") save each bridge step
     *  with its clock time; DiagActivity shows them. Toasts
     *  and notifications proved unreliable for this (Android drops
     *  queued toasts and cuts them to two lines). */
    synchronized void diag(String step) {
        Log.d(TAG, step);
        if (!BuildConfig.DIAG) return;
        String line = new java.text.SimpleDateFormat("HH:mm:ss.S", java.util.Locale.ROOT)
                .format(new java.util.Date()) + " " + step;
        SharedPreferences sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String old = sp.getString(DIAG_KEY, "");
        if (old.length() > 6000) old = old.substring(old.length() - 6000);
        sp.edit().putString(DIAG_KEY, old + line + "\n").commit();
    }

    CustomTabsCallback callback() {
        return callback;
    }

    /** A new launch: the newest launcher owns the session from now on. */
    void attach(KeptTwaLauncher l) {
        diag("--- launch ---");
        main.post(() -> {
            if (launcher != null && launcher != l) launcher.reallyDestroy();
            launcher = l;
            session = null;
            validated = false;
            channelReady = false;
            retries = 0;
            warmUp();
        });
    }

    private void onPageLoaded() {
        CustomTabsSession s = launcher != null ? launcher.session() : null;
        diag("page loaded, browser " + browser() + ", session " + (s != null));
        if (s == null) return;
        channelAsked = false;              // a new page needs its own port
        if (s != session) {
            session = s;
            validated = false;
            channelReady = false;
            boolean asked = s.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, ORIGIN, null);
            diag("validate requested: " + asked);
            if (!asked && retries++ < 2) {
                warmUp();
                main.postDelayed(this::validate, 2000);
            }
            return;
        }
        if (validated) requestChannel();   // reload: the page needs a new port
        else validate();                   // an earlier check failed: ask again
    }

    /** Chrome answers validateRelationship() with false until the app
     *  has called warmup() on it (TwaLauncher never does), so warm the
     *  serving browser up as soon as a launch starts. */
    private void warmUp() {
        String p = launcher != null ? launcher.provider() : null;
        if (p == null) p = androidx.browser.customtabs.CustomTabsClient.getPackageName(app, null);
        boolean ok = p != null && androidx.browser.customtabs.CustomTabsClient.connectAndInitialize(app, p);
        diag("warmup " + p + ": " + ok);
    }

    private void validate() {
        if (session == null) return;
        boolean asked = session.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, ORIGIN, null);
        diag("validate requested again: " + asked);
        if (!asked && retries++ < 2) {
            warmUp();
            main.postDelayed(this::validate, 2000);
        }
    }

    private String browser() {
        String p = launcher != null ? launcher.provider() : null;
        if (p == null) p = androidx.browser.customtabs.CustomTabsClient.getPackageName(app, null);
        if (p == null) return "?";
        try {
            return p + " " + app.getPackageManager().getPackageInfo(p, 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return p;
        }
    }

    private void requestChannel() {
        if (session == null) return;
        channelReady = false;
        channelAsked = true;
        boolean ok = session.requestPostMessageChannel(ORIGIN, ORIGIN, new Bundle());

        diag("channel requested: " + ok);
    }

    private class Callback extends QualityEnforcer {
        @Override
        public void onNavigationEvent(int navigationEvent, @Nullable Bundle extras) {
            super.onNavigationEvent(navigationEvent, extras);
            if (navigationEvent == NAVIGATION_FINISHED) main.post(PhoneBridge.this::onPageLoaded);
            else if (navigationEvent == NAVIGATION_FAILED) diag("navigation failed");
        }

        @Override
        public void onRelationshipValidationResult(int relation, @NonNull Uri requestedOrigin,
                boolean result, @Nullable Bundle extras) {
            super.onRelationshipValidationResult(relation, requestedOrigin, result, extras);
            diag("relationship " + requestedOrigin + ": " + result);
            main.post(() -> {
                // Chromium checks the origin again for every channel request
                // and reports it here; answering that with another request
                // loops (seen on a phone: a new channel every few ms, so the
                // page's port was always already replaced). One request per
                // page load.
                if (channelAsked) return;
                validated = result;
                if (result) {
                    requestChannel();
                } else if (retries++ < 2) {
                    // The browser may still be fetching assetlinks.json.
                    main.postDelayed(PhoneBridge.this::validate, 4000);
                } else {
                    // Some browsers open the channel anyway; harmless if not.
                    requestChannel();
                }
            });
        }

        @Override
        public void onMessageChannelReady(@Nullable Bundle extras) {
            super.onMessageChannelReady(extras);
            diag("channel ready");
            io.execute(inFlight::clear);
            main.post(() -> {
                channelReady = true;
                // The first message hands the page its port (phone.js).
                // state() asks Health Connect: off the main thread.
                // A single app only answers Passwords' fingerprint unlock.
                io.execute(() -> {
                    if (FULL) {
                        send(state());
                        sendTicksNow();
                        sendSavesNow();
                    }
                    if (BIO) send(BioVault.state(app));
                    if (BIO && !FULL) {
                        send(afStateMsg());
                        sendSavesNow();
                    }
                });
            });
        }

        @Override
        public void onPostMessage(@NonNull String message, @Nullable Bundle extras) {
            super.onPostMessage(message, extras);
            diag("message from page, " + message.length() + " chars: "
                    + message.substring(0, Math.min(120, message.length())));
            if (message.length() > MAX_MESSAGE) return;
            io.execute(() -> handle(message));
        }
    }

    /** Tasks ticked on the To-Do widget (v7): sent on every channel
     *  until the page answers {t:"applied", what:"ticks"}. */
    void sendTicks() {
        io.execute(this::sendTicksNow);
    }

    private void sendTicksNow() {
        JSONArray items = AgendaWidgets.pending(app);
        if (items.length() == 0) return;
        try {
            JSONObject o = new JSONObject();
            o.put("t", "ticks");
            o.put("items", items);
            diag("widget ticks sent: " + items.length());
            send(o);
        } catch (JSONException ignored) {
        }
    }

    /** PW-AF3: logins the person chose to save in another app, sent on
     *  every channel until the page answers {t:"applied", what:"af-save"}. */
    void sendSaves() {
        io.execute(this::sendSavesNow);
    }

    private void sendSavesNow() {
        JSONArray items = AfVault.pendingSaves(app);
        if (items.length() == 0) return;
        try {
            JSONObject o = new JSONObject();
            o.put("t", "af-save");
            o.put("items", items);
            diag("logins to save sent: " + items.length());
            send(o);
        } catch (JSONException ignored) {
        }
    }

    /** orOS Passwords (the single app): fingerprint unlock (PW-BIO) and
     *  autofill (PW-AF2/3) only, nothing of Contacts, Calendar… */
    static boolean soloTakes(String t, JSONObject m) {
        if ("pw-bio".equals(t) || "af-keys".equals(t) || "af-index".equals(t) || "af-state".equals(t) || "clip".equals(t) || "nfc".equals(t)) return true;
        if ("clear".equals(t)) return "af".equals(m.optString("what"));
        if ("applied".equals(t)) return "af-save".equals(m.optString("what"));
        return false;
    }

    /** {t:"af-keys", idx, names, af}, the keys made once; a failure
     *  answers {t:"error", what:"af-keys", msg} so the page stops waiting. */
    private void sendAfKeys() {
        try {
            JSONObject o = new JSONObject();
            o.put("t", "af-keys");
            if (AfFeed.sync(app)) {
                // v13 (PW-AF6): orOS Passwords' keys; the page seals for it
                JSONObject k = AfFeed.keys(app);
                if (k.has("err")) throw new IllegalStateException("orOS Passwords: " + k.optString("err"));
                o.put("idx", k.optString("idx"));
                o.put("names", k.optString("names"));
                JSONObject a = k.optJSONObject("af");
                if (a == null) a = new JSONObject();
                a.put("via", "pass");
                o.put("af", a);
                diag("autofill keys of orOS Passwords sent");
            } else {
                AfVault.ensureKeys();
                o.put("idx", AfVault.publicKey(AfVault.ALIAS_INDEX));
                o.put("names", AfVault.publicKey(AfVault.ALIAS_NAMES));
                o.put("af", afState());
                diag("autofill keys sent");
            }
            send(o);
        } catch (Exception e) {
            Log.w(TAG, "autofill keys failed", e);
            diag("af-keys failed: " + e);
            JSONObject err = new JSONObject();
            try {
                err.put("t", "error");
                err.put("what", "af-keys");
                err.put("msg", String.valueOf(e.getMessage()));
            } catch (JSONException ignored) {
            }
            send(err);
        }
    }

    /** {t:"af-state", af, pkg} (v10): autofill without the full state. */
    private JSONObject afStateMsg() {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "af-state");
            o.put("af", afState());
            o.put("pkg", app.getPackageName());
            o.put("clip", true);   // v14 (PW-CLIP)
            o.put("nfc", nfcState(app));   // v15 (PW-K6)
        } catch (JSONException ignored) {
        }
        return o;
    }

    /** v15 (PW-K6): can this phone read a card? ok | off (NFC turned off) | none. */
    static String nfcState(Context c) {
        if (!BIO) return "none";
        try {
            NfcAdapter a = NfcAdapter.getDefaultAdapter(c);
            return a == null ? "none" : a.isEnabled() ? "ok" : "off";
        } catch (RuntimeException e) {
            return "none";
        }
    }

    /** PW-BIO: BioActivity's answer (and the new state) to the page. */
    void sendBio(JSONObject msg) {
        send(msg);
    }

    /** Called by PermissionActivity after Android answered. */
    void permissionsChanged() {
        io.execute(() -> send(state()));
    }

    private void send(JSONObject msg) {
        main.post(() -> {
            if (session == null || !channelReady) return;
            int r = session.postMessage(msg.toString(), null);
            diag("postMessage " + msg.optString("t") + ": " + r);
        });
    }

    boolean granted(String[] perms) {
        for (String p : perms) {
            if (app.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    private String permState(String kind, String[] perms) {
        if (granted(perms)) return "granted";
        SharedPreferences sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return sp.getBoolean("asked-" + kind, false) ? "denied" : "ask";
    }

    private JSONObject state() {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "state");
            o.put("v", 1);
            o.put("contacts", permState("contacts", CONTACTS_PERMS));
            o.put("calendar", permState("calendar", CALENDAR_PERMS));
            o.put("reminders", Reminders.permission(app));
            o.put("exact", Reminders.exact(app));
            o.put("widgets", Widgets.count(app));
            o.put("wcal", AgendaWidgets.count(app, CalendarWidget.class));
            o.put("wtodo", AgendaWidgets.count(app, TodoWidget.class));
            o.put("health", HealthBridge.status(app));
            o.put("drive", hasDrive(app));
            o.put("rec", ScreenRecordService.running());   // QS-REC-1: the app records the screen
            o.put("near", FULL);   // ΑΥΤ-7 NEAR-A: LocalSend files nearby (NearbyActivity)
            o.put("app", BuildConfig.VERSION_NAME);
            o.put("af", afState());
            o.put("clip", true);   // v14 (PW-CLIP): secrets copy through the app
            o.put("nfc", nfcState(app));   // v15 (PW-K6): card reading
            o.put("gh", GateHost.info(app));   // v16 (GATE-PHONE): the Gate open while orOS is closed
        } catch (JSONException ignored) {
        }
        return o;
    }

    /** Passwords autofill (v8): whether orOS is the phone's autofill
     *  service, whether keys and a sealed copy are here, and when the
     *  copy was made. Public keys only after {t:"af-keys"}. v13 (PW-AF6):
     *  in the orOS app with orOS Passwords installed, orOS Passwords'
     *  state, with via:"pass" (and err when it did not answer). */
    private JSONObject afState() throws JSONException {
        if (AfFeed.sync(app)) {
            JSONObject r = AfFeed.state(app), a = r.optJSONObject("af");
            if (a == null) {
                a = new JSONObject();
                a.put("svc", false);
                a.put("keys", false);
                a.put("stored", false);
                a.put("at", 0);
                a.put("err", r.optString("err", "error"));
            }
            a.put("via", "pass");
            return a;
        }
        return AfVault.state(app);
    }

    /** Edits made on the phone in the orOS account go to the page (v2). */
    private void sendChanges() {
        sendChanges("contacts");
        sendChanges("calendar");
    }

    private void sendChanges(String what) {
        boolean contacts = "contacts".equals(what);
        if (!granted(contacts ? CONTACTS_PERMS : CALENDAR_PERMS)) return;
        if (!OrosAccount.syncOn(app, contacts ? ContactsContract.AUTHORITY : CalendarContract.AUTHORITY)) return;
        try {
            JSONArray all = contacts ? new ContactsWriter(app).changes() : new CalendarWriter(app).changes();
            JSONArray ch = new JSONArray();
            for (int i = 0; i < all.length(); i++) {
                JSONObject it = all.optJSONObject(i);
                if (it == null) continue;
                String key = what + ":" + it.optString("ref"), text = it.toString();
                if (text.equals(inFlight.get(key))) continue;
                inFlight.put(key, text);
                ch.put(it);
            }
            if (ch.length() == 0) return;
            JSONObject o = new JSONObject();
            o.put("t", "changes");
            o.put("what", what);
            o.put("items", ch);
            diag(what + " changes sent: " + ch.length());
            send(o);
        } catch (Exception e) {
            diag(what + " changes failed: " + e);
        }
    }

    private void handle(String message) {
        JSONObject m;
        try {
            m = new JSONObject(message);
        } catch (JSONException e) {
            return;
        }
        String t = m.optString("t");
        // A single app takes only Passwords' fingerprint unlock.
        if (!FULL && !(BIO && soloTakes(t, m))) return;
        String what = "clear".equals(t) ? m.optString("what") : t;
        long seq = m.optLong("seq", 0);
        try {
            switch (t) {
                case "state":
                    send(state());
                    sendChanges();
                    sendTicksNow();
                    sendSavesNow();
                    return;
                case "seen":
                    seenVisible = m.optBoolean("v");
                    seenAt = System.currentTimeMillis();
                    return;
                case "reminders": {
                    int n = Reminders.apply(app, m.optJSONArray("items"));
                    JSONObject done = new JSONObject();
                    done.put("t", "done");
                    done.put("what", "reminders");
                    done.put("seq", seq);
                    done.put("added", n);
                    diag("reminders armed: " + n + (Reminders.exact(app) ? "" : " (inexact)"));
                    send(done);
                    return;
                }
                case "today": {
                    JSONObject data = m.optJSONObject("data");
                    if (data == null) throw new IllegalArgumentException("bad data");
                    Widgets.save(app, data);
                    diag("widget rows: " + (data.optJSONArray("rows") == null ? 0 : data.optJSONArray("rows").length()));
                    return;
                }
                case "agenda": {
                    AgendaWidgets.save(app, m);
                    diag("widget agenda: " + (m.optJSONArray("cal") == null ? "-" : m.optJSONArray("cal").length())
                            + " events, " + (m.optJSONArray("todo") == null ? "-" : m.optJSONArray("todo").length()) + " tasks");
                    return;
                }
                case "health": {
                    if (!HealthBridge.available(app)) throw new IllegalStateException("no Health Connect");
                    JSONObject in = HealthBridge.sync(app, m);
                    diag("health: wrote " + in.optInt("wrote") + ", removed " + in.optInt("removed")
                            + ", in " + (in.optJSONArray("steps") == null ? 0 : in.optJSONArray("steps").length()) + " days of steps");
                    send(in);
                    JSONObject done = new JSONObject();
                    done.put("t", "done");
                    done.put("what", "health");
                    done.put("seq", seq);
                    done.put("added", in.optInt("wrote"));
                    done.put("removed", in.optInt("removed"));
                    send(done);
                    return;
                }
                case "applied": {
                    String w = m.optString("what");
                    JSONArray refs = m.optJSONArray("refs");
                    if ("af-save".equals(w)) {
                        AfVault.takenSaves(app, refs);
                        diag("logins to save taken: " + (refs == null ? 0 : refs.length()));
                        return;
                    }
                    if ("ticks".equals(w)) {
                        AgendaWidgets.taken(app, refs);
                        Widgets.update(app);
                        diag("widget ticks taken: " + (refs == null ? 0 : refs.length()));
                        return;
                    }
                    for (int i = 0; refs != null && i < refs.length(); i++) inFlight.remove(w + ":" + refs.optString(i));
                    if ("calendar".equals(w) && granted(CALENDAR_PERMS)) {
                        new CalendarWriter(app).ack(refs);
                    } else if ("contacts".equals(w) && granted(CONTACTS_PERMS)) {
                        new ContactsWriter(app).ack(refs, m.optJSONObject("ids"));
                    } else {
                        return;
                    }
                    diag(w + " changes taken: " + (refs == null ? 0 : refs.length()));
                    return;
                }
                case "contacts":
                case "calendar": {
                    JSONArray items = m.optJSONArray("items");
                    if (items == null || items.length() > MAX_ITEMS) throw new IllegalArgumentException("bad items");
                    String authority = "contacts".equals(t) ? ContactsContract.AUTHORITY : CalendarContract.AUTHORITY;
                    if (!OrosAccount.syncOn(app, authority)) throw new IllegalStateException(SYNC_OFF);
                    int[] n;
                    if ("contacts".equals(t)) {
                        if (!granted(CONTACTS_PERMS)) throw new SecurityException("no permission");
                        n = new ContactsWriter(app).apply(items);
                    } else {
                        if (!granted(CALENDAR_PERMS)) throw new SecurityException("no permission");
                        CalendarWriter w = new CalendarWriter(app);
                        n = w.apply(items);
                        if (BuildConfig.DIAG) diag("calendar colours: " + w.colorCheck(items));
                    }
                    JSONObject done = new JSONObject();
                    done.put("t", "done");
                    done.put("what", t);
                    done.put("seq", seq);
                    done.put("added", n[0]);
                    done.put("updated", n[1]);
                    done.put("removed", n[2]);
                    done.put("kept", n[3]);
                    diag(t + " written: +" + n[0] + " ~" + n[1] + " -" + n[2] + " =" + n[3]);
                    OrosAccount.synced(app, authority);
                    send(done);
                    sendChanges(t);
                    return;
                }
                case "pw-bio": {
                    if (!BIO) return;
                    String op = m.optString("op"), kid = m.optString("kid");
                    if ("want".equals(op)) {
                        BioVault.announce(m.optString("act"), kid, m.optString("n"), m.optString("use"));
                        diag("fingerprint request " + m.optString("act"));
                    } else if ("clear".equals(op)) {
                        BioVault.clear(app, kid);
                        send(BioVault.state(app));
                    } else if ("state".equals(op)) {
                        send(BioVault.state(app));
                    }
                    return;
                }
                case "af-state":
                    send(afStateMsg());
                    return;
                case "gate-host": {
                    // v16 (GATE-PHONE): op "want" with n announces the tap's link
                    // (GateHostActivity); op "on" with b, the page's PAIR-1 bundle
                    // (sealed with a Keystore key until the hidden orOS took it);
                    // op "off" stops it and erases what it kept (GP-3: with what,
                    // only that use; the hidden orOS stays for the other one). The answer is
                    // the next state (gh); the bundle is never written to the trail.
                    String op = m.optString("op");
                    if ("want".equals(op)) { GateHost.want(m.optString("n")); return; }   // the tap's link follows
                    if (!"on".equals(op) && !"off".equals(op)) return;
                    final JSONObject b = m.optJSONObject("b");
                    final String tap = m.optString("n");
                    // GP-3: what = "gate" or "notify"; an off without it turns everything off
                    final String what = "notify".equals(m.optString("what")) ? "notify" : "gate".equals(m.optString("what")) ? "gate" : null;
                    keyIo.execute(() -> {
                        try {
                            if ("on".equals(op)) GateHost.enable(app, b, tap, what);
                            else if (what == null) GateHost.disable(app);
                            else GateHost.disable(app, what);
                            diag("gate-host " + op);
                        } catch (Exception e) {
                            diag("gate-host " + op + " failed: " + e.getClass().getSimpleName());
                        }
                        send(state());
                    });
                    return;
                }
                case "nfc": {
                    // v15 (PW-K6): the page announces the tap that opens NfcActivity
                    if (!BIO) return;
                    if ("want".equals(m.optString("op"))) {
                        NfcActivity.announce(m.optString("n"));
                        diag("card reading request");
                    }
                    return;
                }
                case "clip": {
                    // v14 (PW-CLIP): op "set" copies text marked sensitive and
                    // clears it after ms; op "clear" clears the app's copy now.
                    String op = m.optString("op");
                    final boolean set = "set".equals(op);
                    if (!set && !"clear".equals(op)) return;
                    final String text = set ? m.optString("text", "") : "";
                    if (set && (text.isEmpty() || text.length() > Clip.MAX_CHARS)) throw new IllegalArgumentException("bad text");
                    final long ms = m.optLong("ms", 0);
                    final long cseq = seq;
                    main.post(() -> {
                        JSONObject o = new JSONObject();
                        try {
                            o.put("what", "clip");
                            o.put("seq", cseq);
                            o.put("op", set ? "set" : "clear");
                            try {
                                if (set) Clip.set(app, text, ms);
                                else Clip.clear(app);
                                o.put("t", "done");
                            } catch (RuntimeException e) {
                                o.put("t", "error");
                                o.put("msg", e.getClass().getSimpleName());
                            }
                        } catch (JSONException ignored) {
                        }
                        diag("clip " + (set ? "set" : "clear") + ": " + o.optString("t"));   // never the text
                        send(o);
                    });
                    return;
                }
                case "af-keys":
                    keyIo.execute(this::sendAfKeys);
                    return;
                case "af-index": {
                    JSONObject idx = m.optJSONObject("idx"), names = m.optJSONObject("names");
                    if (!AfVault.validBlob(idx) || !AfVault.validBlob(names)) throw new IllegalArgumentException("bad blob");
                    long at = m.optLong("at", System.currentTimeMillis());
                    String k = m.optString("k", "");
                    JSONObject done = new JSONObject();
                    done.put("t", "done");
                    done.put("what", "af-index");
                    done.put("seq", seq);
                    if (AfFeed.sync(app)) {
                        // v13 (PW-AF6): sealed for orOS Passwords, stored there
                        JSONObject r = AfFeed.index(app, idx, names, at, k);
                        if (r.optBoolean("keys")) keyIo.execute(this::sendAfKeys);   // sealed with old keys
                        if (r.has("err")) throw new IllegalStateException(r.optString("err"));
                        JSONObject a = r.optJSONObject("af");
                        if (a == null) a = new JSONObject();
                        a.put("via", "pass");
                        done.put("af", a);
                        diag("autofill copy handed to orOS Passwords");
                    } else {
                        if (!AfVault.hasKeys()) throw new IllegalStateException("no keys");
                        if (!AfFeed.keyFits(k, AfVault.publicKey(AfVault.ALIAS_INDEX))) {
                            keyIo.execute(this::sendAfKeys);
                            throw new IllegalStateException("keys changed");
                        }
                        AfVault.save(app, idx, names, at);
                        done.put("af", afState());
                        diag("autofill copy stored");
                    }
                    send(done);
                    return;
                }
                case "clear":
                    if ("af".equals(what)) {
                        if (AfFeed.sync(app)) AfFeed.clear(app);   // v13: the switch is one for both apps
                        AfVault.clear(app);
                        AfVault.deleteKeys();
                        send(FULL ? state() : afStateMsg());
                        return;
                    }
                    if ("contacts".equals(what) && granted(CONTACTS_PERMS)) new ContactsWriter(app).clear();
                    else if ("calendar".equals(what) && granted(CALENDAR_PERMS)) new CalendarWriter(app).clear();
                    else if ("reminders".equals(what)) Reminders.clear(app);
                    else if ("health".equals(what)) HealthBridge.clear(app);
                    return;
                default:
            }
        } catch (Exception e) {
            Log.w(TAG, "message " + t + " failed", e);
            diag(t + " failed: " + e);
            JSONObject err = new JSONObject();
            try {
                err.put("t", "error");
                err.put("what", what);
                err.put("seq", seq);
                err.put("msg", String.valueOf(e.getMessage()));
            } catch (JSONException ignored) {
            }
            send(err);
        }
    }
}
