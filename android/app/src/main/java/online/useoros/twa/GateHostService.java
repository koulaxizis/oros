package online.useoros.twa;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * GATE-PHONE: the hidden orOS for orOS Gate while orOS is closed.
 *
 * Runs in its own process (":gate", see {@link OrosApp}) so its WebView
 * keeps its storage apart from everything else and Off can erase it
 * whole. A foreground service of type specialUse (dataSync stops after
 * 6 hours a day on Android 15) with one quiet notification and Stop.
 *
 * The WebView opens https://useoros.online/?gate-host=&lt;nonce&gt; with the
 * user agent token "orOSGateHost/1"; gate/gate.js then asks
 * /__oros/gate-host?n=&lt;nonce&gt; and this service answers it, as the
 * launcher does on a computer (oros-portable launcher/gatehost.go):
 * {can, on, running, tray, host, kind:"bg", bg, phone:true, yield}.
 * The first answers to the right nonce also carry pair, the visible
 * orOS's PAIR-1 bundle, until the page says it took it (&amp;took=1).
 * A POST (the page turning itself off under Sensitive work) turns the
 * whole thing off. The WebView loads only useoros.online, opens no
 * dialog, reads no file and has no JavaScript interface.
 */
public class GateHostService extends Service {
    static final String ACT_START = "online.useoros.twa.GATE_HOST_START";
    static final String ACT_STOP = "online.useoros.twa.GATE_HOST_STOP";
    private static final String CH = "gate-host";
    private static final int NOTE = 7301;
    static final String UA_TOKEN = "orOSGateHost/1";

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private String nonce = "";
    private String uses = "";   // GP-3: "gate", "notify" or both; a change opens the page again
    private boolean stopping;

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String act = intent != null ? intent.getAction() : null;
        JSONObject st = GateHost.state(this);
        if (ACT_STOP.equals(act) && intent.getBooleanExtra("off", false)) {
            // Stop in the notification: the same as the switch in orOS.
            GateHost.disable(getApplicationContext());
            return START_NOT_STICKY;
        }
        if (ACT_STOP.equals(act) || !GateHost.can() || !st.optBoolean("on")) { end(); return START_NOT_STICKY; }
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(NOTE, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(NOTE, note());
        } catch (RuntimeException e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String n = st.optString("n");
        if (!n.matches("[A-Za-z0-9_-]{32}")) { end(); return START_NOT_STICKY; }
        boolean reload = intent != null && intent.getBooleanExtra("reload", false) && GateHost.stale(this, GateHostReceiver.STALE);
        String now = (GateHost.gateOn(st) ? "gate" : "") + (GateHost.notifyOn(st) ? "+notify" : "");
        if (web == null || !n.equals(nonce) || reload || !now.equals(uses)) { nonce = n; uses = now; open(); }   // GP-2: a page that stopped asking opens again
        GateHostReceiver.clearWarn(this);
        return START_STICKY;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void open() {
        close();
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setGeolocationEnabled(false);
        s.setUserAgentString(s.getUserAgentString() + " " + UA_TOKEN);
        CookieManager.getInstance().setAcceptCookie(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !ours(r.getUrl());   // never leaves orOS; nothing else opens from here
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return answer(r);
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // The page crashed or Android took its memory: start it again a little later.
                if (v == web) { web = null; try { v.destroy(); } catch (RuntimeException ignored) { } }
                main.postDelayed(() -> { if (!stopping && web == null) open(); }, 15_000);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // Nobody is at this screen: every dialog is answered "no".
            @Override public boolean onJsAlert(WebView v, String u, String m, JsResult r) { r.cancel(); return true; }
            @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) { r.cancel(); return true; }
            @Override public boolean onJsBeforeUnload(WebView v, String u, String m, JsResult r) { r.confirm(); return true; }
        });
        if (Build.VERSION.SDK_INT >= 24) {
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return answer(r); }
            });
        }
        web.loadUrl("https://" + GateHost.HOST + "/?gate-host=" + nonce);
    }

    static boolean ours(Uri u) {
        return u != null && "https".equals(u.getScheme()) && GateHost.HOST.equals(u.getHost()) && u.getPort() == -1;
    }

    /** /__oros/gate-host and /__oros/notify for the page (any thread). */
    private WebResourceResponse answer(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (ours(u) && "/__oros/notify".equals(u.getPath())) return notify(r, u);
        if (!ours(u) || !"/__oros/gate-host".equals(u.getPath())) return null;
        String n = u.getQueryParameter("n");
        boolean me = n != null && !nonce.isEmpty() && nonce.equals(n);
        if (!"GET".equalsIgnoreCase(r.getMethod())) {
            // POST from the page: Sensitive work turned it off there (gate.js hostSet(false)).
            if (me || n == null) main.post(() -> GateHost.disable(getApplicationContext()));
            return json(new JSONObject());
        }
        JSONObject o = new JSONObject();
        try {
            JSONObject st = GateHost.state(this);
            boolean on = st.optBoolean("on");
            o.put("can", true);
            o.put("on", GateHost.gateOn(st));
            o.put("notify", GateHost.notifyOn(st));
            o.put("running", true);
            o.put("tray", false);
            o.put("host", me && GateHost.gateOn(st));
            o.put("notifyHost", me && GateHost.notifyOn(st));   // GP-3: notifications.js bgStart
            o.put("kind", "bg");
            o.put("bg", true);
            o.put("phone", true);
            o.put("yield", false);
            if (me && on) {
                GateHost.seen(this);
                if ("1".equals(u.getQueryParameter("took"))) GateHost.dropPair(this);
                else {
                    String p = GateHost.openPair(this);
                    if (p != null) o.put("pair", new JSONObject(p));
                }
            }
        } catch (JSONException ignored) {
        }
        return json(o);
    }

    /** GP-3: the hidden orOS's notices as the phone's own (notifications.js
     *  deskCheck / deskSend, phone form: a GET, since a POST body cannot be
     *  read here). Without title: {ok} = the notifications switch is on.
     *  With title and this page's n: handed to the main process
     *  (GateHostReceiver), which leaves out what the phone already rings
     *  and everything while orOS is on screen. */
    private WebResourceResponse notify(WebResourceRequest r, Uri u) {
        JSONObject o = new JSONObject();
        boolean on = GateHost.notifyOn(GateHost.state(this));
        String title = u.getQueryParameter("title");
        try {
            if (title == null) { o.put("ok", on); return json(o); }
            String n = u.getQueryParameter("n");
            boolean me = n != null && !nonce.isEmpty() && nonce.equals(n);
            if (!"GET".equalsIgnoreCase(r.getMethod()) || !me || !on) { o.put("ok", false); return json(o); }
            Intent i = new Intent(this, GateHostReceiver.class).setAction(GateHostReceiver.ACT_NOTE)
                    .putExtra("title", cut(title, 63))
                    .putExtra("body", cut(u.getQueryParameter("body"), 250))
                    .putExtra("app", cut(u.getQueryParameter("app"), 40))
                    .putExtra("tag", cut(u.getQueryParameter("tag"), 160))
                    .putExtra("link", cut(u.getQueryParameter("link"), 200));
            sendBroadcast(i);
            o.put("ok", true);
        } catch (JSONException ignored) {
        }
        return json(o);
    }

    private static String cut(String s, int n) {
        if (s == null) return "";
        s = s.replaceAll("[\\u0000-\\u001f\\u007f]", " ");
        return s.length() > n ? s.substring(0, n) : s;
    }

    private static WebResourceResponse json(JSONObject o) {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        return new WebResourceResponse("application/json", "utf-8", 200, "OK", h,
                new ByteArrayInputStream(o.toString().getBytes(StandardCharsets.UTF_8)));
    }

    private void close() {
        WebView w = web;
        web = null;
        if (w == null) return;
        try {
            w.stopLoading();
            w.loadUrl("about:blank");
            w.destroy();
        } catch (RuntimeException ignored) {
        }
    }

    private void end() {
        stopping = true;
        close();
        if (!GateHost.state(this).optBoolean("on")) {
            // Off: drop what the WebView holds in this process too, before the folder goes.
            try { WebStorage.getInstance().deleteAllData(); } catch (RuntimeException ignored) { }
            try { CookieManager.getInstance().removeAllCookies(null); } catch (RuntimeException ignored) { }
        }
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        stopSelf();
        // The process holds nothing else: end it so the main process can erase the folder.
        main.postDelayed(() -> android.os.Process.killProcess(android.os.Process.myPid()), 1500);
    }

    @Override
    public void onDestroy() {
        stopping = true;
        close();
        super.onDestroy();
    }

    private Notification note() {
        boolean gate = GateHost.gateOn(GateHost.state(this));   // GP-3: only the notifications use it
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(CH) == null) {
                NotificationChannel ch = new NotificationChannel(CH, getString(R.string.channel_gate_host), NotificationManager.IMPORTANCE_MIN);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
        int f = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, GateHostService.class).setAction(ACT_STOP).putExtra("off", true), f);
        PendingIntent openApp = PendingIntent.getActivity(this, 2,
                new Intent(this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), f);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.ic_stat_oros)
                .setContentTitle(getString(gate ? R.string.gh_running : R.string.gh_running_notify))
                .setContentText(getString(gate ? R.string.gh_running_text : R.string.gh_running_notify_text))
                .setOngoing(true)
                .setShowWhen(false)
                .setContentIntent(openApp)
                .addAction(new Notification.Action.Builder(null, getString(R.string.gh_stop), stop).build())
                .build();
    }
}
