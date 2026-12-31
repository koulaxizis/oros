package online.useoros.twa;

import android.app.Application;
import android.os.Build;

/** Holds the phone bridge for the whole process: the TWA session and
 *  its postMessage channel outlive the short-lived LauncherActivity. */
public class OrosApp extends Application {
    private PhoneBridge bridge;

    @Override
    public void onCreate() {
        super.onCreate();
        // GATE-PHONE: the hidden orOS's own process keeps its WebView storage
        // in its own folder (app_webview_gate) and runs nothing else.
        if (Build.VERSION.SDK_INT >= 28 && processName().endsWith(GateHost.PROCESS_SUFFIX)) {
            android.webkit.WebView.setDataDirectorySuffix(GateHost.DIR_SUFFIX);
            return;
        }
        bridge = new PhoneBridge(this);
        if (PhoneBridge.FULL) {
            GateHost.wipe(this);   // a switch-off whose erase did not finish
            if (GateHost.can() && GateHost.state(this).optBoolean("on")) GateHostReceiver.arm(this);   // GP-2: the 15-minute check
        }
        if (BuildConfig.DIAG) diagnostics();
        dropOldDriveCache();
        // PW-AF6: with orOS Passwords installed, its autofill is the
        // phone's only one; this app's own service follows (AfFeed).
        if (PhoneBridge.FULL) new Thread(() -> AfFeed.sync(this), "af-feed").start();
    }

    /** Until wave 5 (DRIVE-APP) this app held orOS Drive itself; its
     *  downloaded copies (files/drive/cache, up to 2 GB, all of them in
     *  the Vault) are not needed any more. Its settings stay, and so does
     *  the Trash of removed phone files (external files/Trash). */
    private void dropOldDriveCache() {
        java.io.File cache = new java.io.File(new java.io.File(getFilesDir(), "drive"), "cache");
        if (!cache.exists()) return;
        new Thread(() -> deleteTree(cache), "drive-cache").start();
    }

    private static void deleteTree(java.io.File f) {
        java.io.File[] kids = f.listFiles();
        if (kids != null) for (java.io.File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** Diagnostic builds: record crashes in the bridge trail and add a
     *  "Bridge diagnostics" shortcut (long-press the app icon). */
    private void diagnostics() {
        bridge.diag("app process started");
        Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            bridge.diag("CRASH " + android.util.Log.getStackTraceString(e));
            if (prev != null) prev.uncaughtException(t, e);
        });
        if (android.os.Build.VERSION.SDK_INT < 25) return;
        try {
            android.content.pm.ShortcutManager sm = getSystemService(android.content.pm.ShortcutManager.class);
            android.content.Intent i = new android.content.Intent(this, DiagActivity.class)
                    .setAction(android.content.Intent.ACTION_VIEW);
            sm.addDynamicShortcuts(java.util.Collections.singletonList(
                    new android.content.pm.ShortcutInfo.Builder(this, "diag")
                            .setShortLabel("Bridge diagnostics")
                            .setIcon(android.graphics.drawable.Icon.createWithResource(this, android.R.drawable.ic_dialog_info))
                            .setIntent(i)
                            .build()));
        } catch (RuntimeException e) {
            android.util.Log.w("orOS", "diag shortcut", e);   // shortcut limit reached
        }
    }

    private static String processName() {
        if (Build.VERSION.SDK_INT >= 28) return Application.getProcessName();
        return "";
    }

    public static PhoneBridge bridge(android.content.Context c) {
        return ((OrosApp) c.getApplicationContext()).bridge;
    }
}
