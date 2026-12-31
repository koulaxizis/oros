package online.useoros.twa;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

/**
 * GATE-PHONE: starts the hidden orOS from the switch's tap.
 *
 * Android 12+ lets an app start a foreground service only while it is in
 * front (the orOS window is Chrome's, not this app's), so the page opens
 * "intent://on?n=…#Intent;scheme=oros-gate;…" inside the tap, after
 * announcing the same one-time n over the bridge ({t:"gate-host",
 * op:"want", n}). This screen shows nothing: it waits for the page's
 * "on" (the sealed sign-in) with that n, starts {@link GateHostService}
 * and finishes. A link nobody announced does nothing.
 * GP-2: "intent://battery#Intent;scheme=oros-gate;…" asks Android to let
 * the app run without battery limits (only while the switch is on).
 */
public class GateHostActivity extends Activity {
    private static final int WANT_TRIES = 20;     // the "want" may come a moment after the link
    private static final int ON_TRIES = 100;      // the sign-in follows once the page made it (10 s)
    private final Handler main = new Handler(Looper.getMainLooper());
    private String n;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri d = getIntent().getData();
        if (d != null && "battery".equals(d.getHost())) { battery(); return; }
        n = d != null && "on".equals(d.getHost()) ? d.getQueryParameter("n") : null;
        if (!GateHost.can() || n == null || !n.matches("[0-9a-f]{32}")) { finish(); return; }
        await(0);
    }

    private void await(int tries) {
        if (isFinishing()) return;
        int s = GateHost.wanted(n);
        if (s == 2) {
            try { GateHost.start(this); } catch (RuntimeException ignored) { }
            finish();
            return;
        }
        if ((s == 0 && tries >= WANT_TRIES) || tries >= ON_TRIES) { finish(); return; }
        main.postDelayed(() -> await(tries + 1), 100);
    }

    /** GP-2 "Let it run in the background": Android's own question
     *  (no battery limits for the orOS app), only while the switch is on. */
    private void battery() {
        if (GateHost.can() && GateHost.state(this).optBoolean("on") && !GateHost.battFree(this)) {
            try {
                startActivity(new android.content.Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + getPackageName())));
            } catch (RuntimeException e) {
                try {   // a phone without that screen: the list of apps instead
                    startActivity(new android.content.Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                } catch (RuntimeException ignored) {
                }
            }
        }
        finish();
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
