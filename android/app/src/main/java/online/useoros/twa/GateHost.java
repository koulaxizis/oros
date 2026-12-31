package online.useoros.twa;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * GATE-PHONE (Chris 2026-12-31 «Προχώρα»): orOS Gate open on this phone
 * while orOS is closed, as the tray does on a computer (GATE-HOST).
 *
 * The visible orOS (a TWA, Chrome's storage) turns it on over the phone
 * bridge ({t:"gate-host", op:"on", b}) with its PAIR-1 bundle (the sync
 * sign-in and passphrase). This class seals the bundle with a Keystore
 * key until the hidden orOS took it, writes the state file and starts
 * {@link GateHostService} in its own process (":gate"), whose WebView
 * keeps its storage in its own folder (data directory suffix "gate").
 *
 * Off erases everything the hidden orOS kept: its WebView folder, the
 * sealed bundle and the Keystore key. Files under noBackupFilesDir are
 * read by both processes (same app), never through SharedPreferences
 * (they cache per process).
 */
final class GateHost {
    static final String PROCESS_SUFFIX = ":gate";
    static final String DIR_SUFFIX = "gate";
    private static final String STATE_FILE = "gate-host.json";
    private static final String PAIR_FILE = "gate-host-pair.json";
    private static final String KEY_ALIAS = "oros-gate-host";
    static final String HOST = "useoros.online";

    private GateHost() {}

    /** The orOS app on Android 9+ (a WebView data folder of its own needs 28). */
    static boolean can() {
        return PhoneBridge.FULL && Build.VERSION.SDK_INT >= 28;
    }

    /** {can, on, running} for the bridge's state message. */
    static JSONObject info(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("can", can());
            JSONObject st = state(c);
            o.put("on", can() && gateOn(st));
            o.put("notify", can() && notifyOn(st));   // GP-3: the phone's notifications from the hidden orOS
            o.put("running", can() && st.optBoolean("on") && st.optLong("seen", 0) > System.currentTimeMillis() - 5 * 60_000L);
            // GP-2: when the hidden orOS last asked (ms, 0 = never), and
            // whether Android lets the app run without battery limits
            o.put("seen", can() && st.optBoolean("on") ? st.optLong("seen", 0) : 0);
            o.put("batt", can() && battFree(c));
        } catch (JSONException ignored) {
        }
        return o;
    }

    /** The hidden orOS runs ("on") for the Gate, for notifications (GP-3), or both.
     *  A state from GP-1/GP-2 (no "gate") is the Gate. */
    static boolean gateOn(JSONObject st) { return st.optBoolean("on") && st.optBoolean("gate", true); }
    static boolean notifyOn(JSONObject st) { return st.optBoolean("on") && st.optBoolean("notify", false); }

    static JSONObject state(Context c) {
        String s = read(new File(c.getNoBackupFilesDir(), STATE_FILE));
        if (s != null) {
            try { return new JSONObject(s); } catch (JSONException ignored) { }
        }
        return new JSONObject();
    }

    static synchronized void writeState(Context c, JSONObject st) {
        write(new File(c.getNoBackupFilesDir(), STATE_FILE), st.toString());
    }

    /** The hidden orOS asked: note when, so "running" is known. */
    static void seen(Context c) {
        JSONObject st = state(c);
        long now = System.currentTimeMillis();
        if (now - st.optLong("seen", 0) < 60_000L) return;
        try { st.put("seen", now); } catch (JSONException ignored) { }
        writeState(c, st);
    }

    // The switch's tap (GateHostActivity): announced n, then "on" with it.
    private static String wantN;
    private static long wantAt;
    private static boolean wantOn;

    static synchronized void want(String n) {
        if (n == null || !n.matches("[0-9a-f]{32}")) return;
        wantN = n;
        wantAt = System.currentTimeMillis();
        wantOn = false;
    }

    /** 0 not announced, 1 announced, 2 announced and turned on: start now. */
    static synchronized int wanted(String n) {
        if (wantN == null || !wantN.equals(n) || System.currentTimeMillis() - wantAt > 30_000L) return 0;
        if (!wantOn) return 1;
        wantN = null;
        return 2;
    }

    private static synchronized void turnedOn(String n) {
        if (wantN != null && wantN.equals(n)) wantOn = true;
    }

    /** Turn on with the visible orOS's PAIR-1 bundle (n: the tap's announcement);
     *  what: "gate" (default) or "notify" (GP-3); the other one stays as it was. */
    static void enable(Context c, JSONObject bundle, String tap, String what) throws Exception {
        if (!can()) throw new IllegalStateException("gate-host unavailable");
        if (bundle == null || bundle.optInt("v") != 1 || bundle.optString("pw").isEmpty()) throw new IllegalArgumentException("bad bundle");
        JSONObject st = state(c);
        boolean was = st.optBoolean("on");
        sealPair(c, bundle.toString());
        String n = was && st.optString("n").matches("[A-Za-z0-9_-]{32}") ? st.optString("n") : nonce();
        JSONObject ns = new JSONObject();
        boolean notify = "notify".equals(what);
        ns.put("on", true);
        ns.put("gate", !notify || (was && gateOn(st)));
        ns.put("notify", notify || (was && notifyOn(st)));
        if (was && st.has("seen")) ns.put("seen", st.optLong("seen"));
        ns.put("n", n);
        ns.put("at", System.currentTimeMillis());
        writeState(c, ns);
        turnedOn(tap);
        GateHostReceiver.arm(c);
        try {
            start(c);   // allowed when the app is in front; else GateHostActivity starts it
        } catch (RuntimeException ignored) {
        }
    }

    /** Turn one use off (GP-3): the hidden orOS keeps running for the other
     *  one; with neither left, everything is turned off and erased. */
    static void disable(Context c, String what) {
        JSONObject st = state(c);
        boolean gate = gateOn(st) && !"gate".equals(what), notify = notifyOn(st) && !"notify".equals(what);
        if (what == null || (!gate && !notify)) { disable(c); return; }
        try {
            st.put("gate", gate);
            st.put("notify", notify);
        } catch (JSONException ignored) {
        }
        writeState(c, st);
        try { start(c); } catch (RuntimeException ignored) { }   // the page opens again for what is left
    }

    /** Turn off and erase everything the hidden orOS kept. */
    static void disable(Context c) {
        JSONObject st = new JSONObject();
        try { st.put("on", false); st.put("wipe", true); } catch (JSONException ignored) { }
        writeState(c, st);
        dropPair(c);
        GateHostReceiver.disarm(c);
        try {
            c.startService(new Intent(c, GateHostService.class).setAction(GateHostService.ACT_STOP));
        } catch (RuntimeException ignored) {   // a background start refused: the process is not running then
        }
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> wipe(c), 4000);
    }

    /** The main process: after Off, remove the WebView folder (the gate process has ended). */
    static void wipe(Context c) {
        JSONObject st = state(c);
        if (st.optBoolean("on") || !st.optBoolean("wipe")) return;
        File dir = new File(c.getApplicationInfo().dataDir, "app_webview_" + DIR_SUFFIX);
        File cache = new File(c.getCacheDir().getParentFile(), "cache/WebView_" + DIR_SUFFIX);
        new Thread(() -> {
            deleteTree(dir);
            deleteTree(cache);
            dropKey();
            JSONObject done = new JSONObject();
            try { done.put("on", false); } catch (JSONException ignored) { }
            if (!state(c).optBoolean("on")) writeState(c, done);
        }, "gate-wipe").start();
    }

    /** The app is on Android's list of apps without battery limits. */
    static boolean battFree(Context c) {
        try {
            android.os.PowerManager pm = c.getSystemService(android.os.PowerManager.class);
            return pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName());
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** True when the hidden orOS should run but has not asked for a while. */
    static boolean stale(Context c, long ms) {
        JSONObject st = state(c);
        if (!can() || !st.optBoolean("on")) return false;
        long seen = Math.max(st.optLong("seen", 0), st.optLong("at", 0));
        return System.currentTimeMillis() - seen > ms;
    }

    static void start(Context c) {
        Intent i = new Intent(c, GateHostService.class).setAction(GateHostService.ACT_START);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    // ---- the bundle, sealed until the hidden orOS took it ----

    /** The bundle for the hidden orOS, or null (none waiting). */
    static String openPair(Context c) {
        String s = read(new File(c.getNoBackupFilesDir(), PAIR_FILE));
        if (s == null) return null;
        try {
            JSONObject o = new JSONObject(s);
            SecretKey k = key(false);
            if (k == null) return null;
            Cipher g = Cipher.getInstance("AES/GCM/NoPadding");
            g.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, Base64.decode(o.getString("iv"), Base64.NO_WRAP)));
            return new String(g.doFinal(Base64.decode(o.getString("ct"), Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    static void dropPair(Context c) {
        //noinspection ResultOfMethodCallIgnored
        new File(c.getNoBackupFilesDir(), PAIR_FILE).delete();
    }

    private static void sealPair(Context c, String plain) throws Exception {
        SecretKey k = key(true);
        Cipher g = Cipher.getInstance("AES/GCM/NoPadding");
        g.init(Cipher.ENCRYPT_MODE, k);
        byte[] ct = g.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        JSONObject o = new JSONObject();
        o.put("iv", Base64.encodeToString(g.getIV(), Base64.NO_WRAP));
        o.put("ct", Base64.encodeToString(ct, Base64.NO_WRAP));
        write(new File(c.getNoBackupFilesDir(), PAIR_FILE), o.toString());
    }

    private static SecretKey key(boolean make) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) return (SecretKey) ks.getKey(KEY_ALIAS, null);
        if (!make) return null;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return g.generateKey();
    }

    private static void dropKey() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) ks.deleteEntry(KEY_ALIAS);
        } catch (Exception ignored) {
        }
    }

    // ---- small helpers ----

    static String nonce() {
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static String read(File f) {
        if (!f.exists()) return null;
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); if (out.size() > 64 * 1024) return null; }
            return out.toString("UTF-8");
        } catch (IOException e) {
            return null;
        }
    }

    private static void write(File f, String s) {
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(s.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        } catch (IOException e) {
            return;
        }
        //noinspection ResultOfMethodCallIgnored
        tmp.renameTo(f);
    }

    static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
