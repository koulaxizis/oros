package online.useoros.twa;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Files nearby on the phone (ΑΥΤ-7 wave 3, NEAR-A): LocalSend protocol v2
 * (https://github.com/localsend/protocol), the same as orOS Bridge 0.19
 * (oros-bridge DESIGN decision 26), so the phone sends to and receives
 * from LocalSend on any system, orOS Bridge computers included, on the
 * same Wi-Fi, with no internet or account.
 *
 * Runs only while {@link NearbyActivity} is open (start/stop): no
 * service, no background listening. Discovery: multicast UDP
 * 224.0.0.167:53317 (announce on start and on "look again"; an announce
 * from another device is answered over HTTP /register, then UDP).
 * Receiving: a small HTTP server on 53317 (only private IPv4 peers), each
 * transfer asked to the person first ({@link Listener#ask}, no answer in
 * 60 s = no); files go to Downloads › orOS Nearby (MediaStore on Android
 * 10+, the app's own Downloads folder before), the SHA-256 checked when
 * the sender gives one. Sending: prepare-upload then upload per file, to
 * http or https; https only to the certificate whose SHA-256 is the
 * fingerprint the device announced. Names from the network are made safe
 * ({@link #safeName}); nothing here touches orOS data.
 */
final class Nearby {
    static final String GROUP = "224.0.0.167";
    static final int PORT = 53317;
    static final String API = "/api/localsend/v2/";
    static final long MAX_FILE = 1L << 40;           // 1 TB: the sender's word, checked while writing
    static final int MAX_FILES = 1000, MAX_JSON = 1 << 20;
    static final String FOLDER = "orOS Nearby";

    static final class Device {
        String fp, alias, model, type, ip;
        int port;
        boolean https;
        long seen;
    }
    static final class Incoming {
        String id, name, type, sha;
        long size;
        String token;
        boolean done;
    }
    static final class Ask {
        final String from, model;
        final List<Incoming> files;
        final long total;
        Ask(String from, String model, List<Incoming> files, long total) { this.from = from; this.model = model; this.files = files; this.total = total; }
    }
    interface Answer { void give(boolean yes); }
    interface Listener {
        void devices(List<Device> list);
        /** On a worker thread: call a.give(…) once, from any thread. */
        void ask(Ask a, Answer answer);
        void receiving(String name, int got, int count);
        void received(int got, int failed, boolean cancelled);
        void sending(long sent, long total);
        /** state: done | declined | failed; code: pin | busy | fingerprint | unreachable | other | "" */
        void sent(String state, String code, int sent, int count);
        void stopped(String why);
    }
    static final class Out {
        final Uri uri;
        final String name, type;
        final long size;
        Out(Uri uri, String name, String type, long size) { this.uri = uri; this.name = name; this.type = type; this.size = size; }
    }

    private final Context app;
    private final Listener l;
    private final String fp, alias;
    private final Map<String, Device> devs = Collections.synchronizedMap(new LinkedHashMap<>());
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private volatile boolean on;
    private MulticastSocket udp;
    private ServerSocket tcp;
    private android.net.wifi.WifiManager.MulticastLock lock;
    // the one transfer coming in
    private final Object sess = new Object();
    private String session, sessionFrom;
    private Map<String, Incoming> sessionFiles;
    private int got, failed;
    private volatile boolean asking;
    // the one going out
    private volatile String outSession;
    private volatile Device outTo;
    private volatile boolean outStop;

    Nearby(Context c, Listener l) {
        this.app = c.getApplicationContext();
        this.l = l;
        SharedPreferences sp = app.getSharedPreferences(PhoneBridge.PREFS, Context.MODE_PRIVATE);
        String f = sp.getString("near-fp", null);
        if (f == null || !f.matches("[0-9a-f]{32}")) {
            byte[] b = new byte[16];
            new SecureRandom().nextBytes(b);
            f = hex(b);
            sp.edit().putString("near-fp", f).apply();
        }
        fp = f;
        String m = Build.MODEL == null ? "Android" : Build.MODEL;
        alias = clean("orOS · " + m, 64);
    }

    String alias() { return alias; }

    // ---------- start / stop ----------
    /** Opens the ports; false with stopped("busy") when another app holds 53317. */
    boolean start() {
        if (on) return true;
        try {
            tcp = new ServerSocket();
            tcp.setReuseAddress(true);
            tcp.bind(new InetSocketAddress(PORT), 16);
        } catch (IOException e) {
            closeQuiet(tcp);
            tcp = null;
            l.stopped("busy");
            return false;
        }
        try {
            android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) app.getSystemService(Context.WIFI_SERVICE);
            if (wm != null) { lock = wm.createMulticastLock("oros-nearby"); lock.setReferenceCounted(false); lock.acquire(); }
            udp = new MulticastSocket(null);
            udp.setReuseAddress(true);
            udp.bind(new InetSocketAddress(PORT));
            udp.setTimeToLive(1);
            udp.joinGroup(InetAddress.getByName(GROUP));
        } catch (IOException | SecurityException e) {
            closeQuiet(udp);
            udp = null;                                  // receiving still works when someone knows the address
        }
        on = true;
        pool.execute(this::serve);
        if (udp != null) pool.execute(this::listenUdp);
        announce();
        return true;
    }

    void stop() {
        on = false;
        closeQuiet(tcp);
        closeQuiet(udp);
        if (lock != null && lock.isHeld()) lock.release();
        cancelSend();
        pool.shutdownNow();
    }

    // ---------- discovery ----------
    JSONObject info(boolean announce, Boolean withAnnounce) {
        JSONObject j = new JSONObject();
        try {
            j.put("alias", alias);
            j.put("version", "2.1");
            j.put("deviceModel", Build.MANUFACTURER == null ? "Android" : clean(Build.MANUFACTURER, 32));
            j.put("deviceType", "mobile");
            j.put("fingerprint", fp);
            j.put("port", PORT);
            j.put("protocol", "http");
            j.put("download", false);
            if (withAnnounce != null) j.put("announce", announce);
        } catch (JSONException e) { /* cannot happen */ }
        return j;
    }

    void announce() {
        final MulticastSocket s = udp;
        if (s == null) return;
        pool.execute(() -> {
            byte[] b = info(true, Boolean.TRUE).toString().getBytes(StandardCharsets.UTF_8);
            try { s.send(new DatagramPacket(b, b.length, InetAddress.getByName(GROUP), PORT)); } catch (IOException e) { /* no Wi-Fi */ }
        });
    }

    private void listenUdp() {
        byte[] buf = new byte[8192];
        while (on) {
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            try { udp.receive(p); } catch (IOException e) { if (!on) return; continue; }
            if (!privateV4(p.getAddress())) continue;
            JSONObject j;
            try { j = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8)); } catch (JSONException e) { continue; }
            final Device d = parseDevice(j, p.getAddress().getHostAddress());
            if (d == null || fp.equals(d.fp)) continue;
            seen(d);
            if (j.optBoolean("announce", false)) pool.execute(() -> answerAnnounce(d));
        }
    }

    private void answerAnnounce(Device d) {
        try {
            Reply r = request(d, "POST", API + "register", info(false, null).toString().getBytes(StandardCharsets.UTF_8), 5000);
            if (r.status == 200) return;
        } catch (IOException e) { /* fall back to UDP */ }
        MulticastSocket s = udp;
        if (s == null) return;
        byte[] b = info(false, Boolean.TRUE).toString().getBytes(StandardCharsets.UTF_8);
        try { s.send(new DatagramPacket(b, b.length, InetAddress.getByName(GROUP), PORT)); } catch (IOException e) { /* gone */ }
    }

    static Device parseDevice(JSONObject j, String ip) {
        String a = j.optString("alias", ""), f = j.optString("fingerprint", "");
        int port = j.optInt("port", PORT);
        if (a.isEmpty() || f.isEmpty() || f.length() > 200 || port < 1 || port > 65535) return null;
        Device d = new Device();
        d.alias = clean(a, 64);
        d.model = clean(j.optString("deviceModel", ""), 64);
        String t = j.optString("deviceType", "desktop");
        d.type = t.matches("mobile|desktop|web|headless|server") ? t : "desktop";
        d.fp = f;
        d.ip = ip;
        d.port = port;
        d.https = !"http".equals(j.optString("protocol", "https"));
        d.seen = System.currentTimeMillis();
        return d.alias.isEmpty() ? null : d;
    }

    private void seen(Device d) {
        synchronized (devs) {
            if (!devs.containsKey(d.fp) && devs.size() >= 256) return;
            devs.put(d.fp, d);
        }
        l.devices(devices());
    }

    List<Device> devices() {
        synchronized (devs) { return new ArrayList<>(devs.values()); }
    }

    // ---------- the HTTP server (receiving) ----------
    private void serve() {
        while (on) {
            final Socket s;
            try { s = tcp.accept(); } catch (IOException e) { if (!on) return; continue; }
            if (!privateV4(s.getInetAddress())) { closeQuiet(s); continue; }
            pool.execute(() -> handle(s));
        }
    }

    private static final class Req {
        String method, path;
        Map<String, String> q = new HashMap<>(), h = new HashMap<>();
        long length = -1;
        InputStream in;
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(120000);
            InputStream in = s.getInputStream();
            OutputStream out = s.getOutputStream();
            Req r = readHead(in);
            if (r == null) { respond(out, 400, null); return; }
            route(s, r, out);
        } catch (IOException e) {
            /* the peer went away */
        } finally {
            closeQuiet(s);
        }
    }

    private static Req readHead(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c, n = 0;
        while ((c = in.read()) >= 0) {
            b.write(c);
            if (++n > 16384) return null;
            byte[] a = b.toByteArray();
            int k = a.length;
            if (k >= 4 && a[k - 4] == '\r' && a[k - 3] == '\n' && a[k - 2] == '\r' && a[k - 1] == '\n') break;
        }
        String[] lines = new String(b.toByteArray(), StandardCharsets.ISO_8859_1).split("\r\n");
        if (lines.length == 0) return null;
        String[] first = lines[0].split(" ");
        if (first.length < 2) return null;
        Req r = new Req();
        r.method = first[0];
        String target = first[1];
        int qi = target.indexOf('?');
        r.path = qi >= 0 ? target.substring(0, qi) : target;
        if (qi >= 0) {
            for (String kv : target.substring(qi + 1).split("&")) {
                int e = kv.indexOf('=');
                if (e <= 0) continue;
                try { r.q.put(kv.substring(0, e), java.net.URLDecoder.decode(kv.substring(e + 1), "UTF-8")); } catch (IllegalArgumentException x) { /* skip */ }
            }
        }
        for (int i = 1; i < lines.length; i++) {
            int e = lines[i].indexOf(':');
            if (e > 0) r.h.put(lines[i].substring(0, e).trim().toLowerCase(Locale.ROOT), lines[i].substring(e + 1).trim());
        }
        String cl = r.h.get("content-length");
        if (cl != null) try { r.length = Long.parseLong(cl); } catch (NumberFormatException e) { return null; }
        if (r.h.containsKey("transfer-encoding")) return null;   // LocalSend sends a length
        r.in = in;
        return r;
    }

    private static byte[] body(Req r, int max) throws IOException {
        if (r.length < 0) return new byte[0];
        if (r.length > max) return null;
        byte[] b = new byte[(int) r.length];
        int off = 0;
        while (off < b.length) {
            int n = r.in.read(b, off, b.length - off);
            if (n < 0) throw new IOException("short body");
            off += n;
        }
        return b;
    }

    private static void respond(OutputStream out, int status, JSONObject j) throws IOException {
        byte[] b = j == null ? new byte[0] : j.toString().getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 " + status + " " + (status == 200 ? "OK" : status == 204 ? "No Content" : "Error") + "\r\n"
                + (j != null ? "Content-Type: application/json\r\n" : "")
                + "Content-Length: " + b.length + "\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
        out.write(b);
        out.flush();
    }

    private void route(Socket s, Req r, OutputStream out) throws IOException {
        String p = r.path;
        if (p.equals(API + "info")) { respond(out, 200, info(false, null)); return; }
        if (p.equals(API + "register") && "POST".equals(r.method)) {
            byte[] b = body(r, 65536);
            if (b != null) {
                try {
                    Device d = parseDevice(new JSONObject(new String(b, StandardCharsets.UTF_8)), s.getInetAddress().getHostAddress());
                    if (d != null && !fp.equals(d.fp)) seen(d);
                } catch (JSONException e) { /* ignore */ }
            }
            respond(out, 200, info(false, null));
            return;
        }
        if (p.equals(API + "prepare-upload") && "POST".equals(r.method)) { prepare(s, r, out); return; }
        if (p.equals(API + "upload") && "POST".equals(r.method)) { upload(s, r, out); return; }
        if (p.equals(API + "cancel") && "POST".equals(r.method)) {
            boolean was;
            synchronized (sess) {
                was = session != null && session.equals(r.q.get("sessionId")) && s.getInetAddress().getHostAddress().equals(sessionFrom);
                if (was) endSession();
            }
            respond(out, 200, null);
            if (was) l.received(got, failed, true);
            return;
        }
        respond(out, 404, null);
    }

    private void prepare(Socket s, Req r, OutputStream out) throws IOException {
        byte[] b = body(r, MAX_JSON);
        if (b == null) { respond(out, 413, null); return; }
        JSONObject j;
        try { j = new JSONObject(new String(b, StandardCharsets.UTF_8)); } catch (JSONException e) { respond(out, 400, null); return; }
        JSONObject inf = j.optJSONObject("info"), fl = j.optJSONObject("files");
        if (inf == null || fl == null || fl.length() == 0 || fl.length() > MAX_FILES) { respond(out, 400, null); return; }
        Device from = parseDevice(inf, s.getInetAddress().getHostAddress());
        if (from == null) { respond(out, 400, null); return; }
        List<Incoming> files = new ArrayList<>();
        long total = 0;
        Iterator<String> it = fl.keys();
        while (it.hasNext()) {
            JSONObject f = fl.optJSONObject(it.next());
            if (f == null) { respond(out, 400, null); return; }
            Incoming x = new Incoming();
            x.id = f.optString("id", "");
            x.name = f.optString("fileName", "");
            x.size = f.optLong("size", -1);
            x.type = clean(f.optString("fileType", ""), 100);
            String sha = f.optString("sha256", "");
            x.sha = sha.matches("[0-9a-fA-F]{64}") ? sha.toLowerCase(Locale.ROOT) : null;
            if (x.id.isEmpty() || x.id.length() > 200 || x.name.isEmpty() || x.size < 0 || x.size > MAX_FILE) { respond(out, 400, null); return; }
            total += x.size;
            files.add(x);
        }
        synchronized (sess) {
            if (session != null || asking) { respond(out, 409, null); return; }
            asking = true;
        }
        final Object wait = new Object();
        final int[] said = {0};   // 0 none, 1 yes, 2 no
        l.ask(new Ask(from.alias, from.model, files, total), yes -> {
            synchronized (wait) { if (said[0] == 0) { said[0] = yes ? 1 : 2; wait.notifyAll(); } }
        });
        long end = System.currentTimeMillis() + 60000;
        synchronized (wait) {
            while (said[0] == 0 && on) {
                long left = end - System.currentTimeMillis();
                if (left <= 0) break;
                try { wait.wait(left); } catch (InterruptedException e) { break; }
            }
            if (said[0] == 0) said[0] = 2;
        }
        if (said[0] != 1) {
            synchronized (sess) { asking = false; }
            respond(out, 403, null);
            return;
        }
        JSONObject res = new JSONObject(), toks = new JSONObject();
        synchronized (sess) {
            asking = false;
            session = randomHex(16);
            sessionFrom = s.getInetAddress().getHostAddress();
            sessionFiles = new LinkedHashMap<>();
            got = 0;
            failed = 0;
            for (Incoming x : files) {
                x.token = randomHex(16);
                sessionFiles.put(x.id, x);
                try { toks.put(x.id, x.token); } catch (JSONException e) { /* no */ }
            }
            try { res.put("sessionId", session); res.put("files", toks); } catch (JSONException e) { /* no */ }
        }
        respond(out, 200, res);
    }

    private void upload(Socket s, Req r, OutputStream out) throws IOException {
        Incoming x;
        int count;
        synchronized (sess) {
            if (session == null || !session.equals(r.q.get("sessionId"))) { respond(out, 409, null); return; }
            if (!s.getInetAddress().getHostAddress().equals(sessionFrom)) { respond(out, 403, null); return; }
            x = sessionFiles.get(r.q.get("fileId"));
            if (x == null || x.done || x.token == null || !x.token.equals(r.q.get("token"))) { respond(out, 403, null); return; }
            x.done = true;      // one upload per file
            count = sessionFiles.size();
        }
        if (r.length != x.size) { respond(out, 400, null); fileEnd(false); return; }
        l.receiving(x.name, got, count);
        boolean ok = save(x, r.in);
        respond(out, ok ? 200 : (x.sha != null ? 422 : 500), null);
        fileEnd(ok);
    }

    private void fileEnd(boolean ok) {
        boolean last;
        int g, f;
        synchronized (sess) {
            if (ok) got++; else failed++;
            g = got;
            f = failed;
            last = sessionFiles != null && g + f >= sessionFiles.size();
            if (last) endSession();
        }
        if (last) l.received(g, f, false);
    }

    private void endSession() { session = null; sessionFrom = null; sessionFiles = null; }

    /** Streams one file into Downloads › orOS Nearby; false (and nothing left) when it fails or the checksum differs. */
    private boolean save(Incoming x, InputStream in) {
        String rel = safeName(x.name);
        String dir = FOLDER, leaf = rel;
        int sl = rel.lastIndexOf('/');
        if (sl >= 0) { dir = FOLDER + "/" + rel.substring(0, sl); leaf = rel.substring(sl + 1); }
        ContentResolver cr = app.getContentResolver();
        Uri item = null;
        File file = null;
        OutputStream os = null;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, leaf);
                if (!x.type.isEmpty()) v.put(MediaStore.Downloads.MIME_TYPE, x.type);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + dir);
                v.put(MediaStore.Downloads.IS_PENDING, 1);
                item = cr.insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
                if (item == null) return false;
                os = cr.openOutputStream(item);
            } else {
                File base = app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (base == null) return false;
                File d = new File(base, dir);
                if (!d.isDirectory() && !d.mkdirs()) return false;
                file = free(d, leaf);
                os = new FileOutputStream(file);
            }
            if (os == null) return false;
            byte[] buf = new byte[65536];
            long left = x.size;
            while (left > 0) {
                int n = in.read(buf, 0, (int) Math.min(buf.length, left));
                if (n < 0) throw new IOException("short");
                md.update(buf, 0, n);
                os.write(buf, 0, n);
                left -= n;
            }
            os.close();
            os = null;
            if (x.sha != null && !x.sha.equals(hex(md.digest()))) throw new IOException("checksum");
            if (item != null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.IS_PENDING, 0);
                cr.update(item, v, null, null);
            }
            return true;
        } catch (Exception e) {
            closeQuiet(os);
            if (item != null) try { cr.delete(item, null, null); } catch (RuntimeException ignored) { /* gone */ }
            if (file != null && file.exists() && !file.delete()) file.deleteOnExit();
            return false;
        }
    }

    private static File free(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 2; i < 10000; i++) {
            f = new File(dir, stem + " (" + i + ")" + ext);
            if (!f.exists()) return f;
        }
        return new File(dir, stem + " (" + System.currentTimeMillis() + ")" + ext);
    }

    // ---------- sending ----------
    static final class Reply { int status; String body; }

    void send(final Device d, final List<Out> files, final String pin) {
        outStop = false;
        outTo = d;
        pool.execute(() -> {
            int count = files.size();
            long total = 0;
            JSONObject fl = new JSONObject();
            try {
                for (int i = 0; i < count; i++) {
                    Out o = files.get(i);
                    total += o.size;
                    JSONObject f = new JSONObject();
                    f.put("id", "f" + i);
                    f.put("fileName", clean(o.name, 255));
                    f.put("size", o.size);
                    f.put("fileType", o.type == null || o.type.isEmpty() ? "application/octet-stream" : o.type);
                    fl.put("f" + i, f);
                }
            } catch (JSONException e) { l.sent("failed", "other", 0, count); return; }
            JSONObject body = new JSONObject();
            try { body.put("info", info(false, null)); body.put("files", fl); } catch (JSONException e) { /* no */ }
            String q = pin != null && !pin.isEmpty() ? "?pin=" + Uri.encode(pin) : "";
            Reply r;
            try {
                r = request(d, "POST", API + "prepare-upload" + q, body.toString().getBytes(StandardCharsets.UTF_8), 180000);
            } catch (FingerprintException e) {
                l.sent("failed", "fingerprint", 0, count); return;
            } catch (IOException e) {
                l.sent("failed", "unreachable", 0, count); return;
            }
            if (r.status == 204) { l.sent("done", "", 0, count); return; }
            if (r.status != 200) {
                String code = r.status == 401 ? "pin" : r.status == 409 || r.status == 429 ? "busy" : r.status == 403 ? "" : "other";
                l.sent(r.status == 403 ? "declined" : "failed", code, 0, count);
                return;
            }
            JSONObject res, toks;
            try { res = new JSONObject(r.body); toks = res.getJSONObject("files"); outSession = res.getString("sessionId"); }
            catch (JSONException e) { l.sent("failed", "other", 0, count); return; }
            long sentBytes = 0;
            int ok = 0;
            for (int i = 0; i < count && !outStop; i++) {
                String tok = toks.optString("f" + i, "");
                if (tok.isEmpty()) continue;             // the other side did not want it
                Out o = files.get(i);
                String path = API + "upload?sessionId=" + Uri.encode(outSession) + "&fileId=f" + i + "&token=" + Uri.encode(tok);
                try (InputStream in = app.getContentResolver().openInputStream(o.uri)) {
                    if (in == null) continue;
                    final long base = sentBytes;
                    final long all = total;
                    Reply u = upload(d, path, in, o.size, n -> l.sending(base + n, all));
                    if (u.status == 200) ok++;
                } catch (FingerprintException e) {
                    l.sent("failed", "fingerprint", ok, count); return;
                } catch (IOException | SecurityException e) {
                    if (outStop) break;
                }
                sentBytes += o.size;
                l.sending(sentBytes, total);
            }
            outSession = null;
            l.sent("done", outStop ? "stopped" : "", ok, count);
        });
    }

    void cancelSend() {
        outStop = true;
        final String s = outSession;
        final Device d = outTo;
        if (s == null || d == null || pool.isShutdown()) return;
        pool.execute(() -> {
            try { request(d, "POST", API + "cancel?sessionId=" + Uri.encode(s), new byte[0], 5000); } catch (IOException e) { /* gone */ }
        });
    }

    static final class FingerprintException extends IOException { FingerprintException() { super("fingerprint"); } }
    interface Progress { void at(long n); }

    private HttpURLConnection open(Device d, String path, int timeout) throws IOException {
        URL u = new URL((d.https ? "https" : "http") + "://" + d.ip + ":" + d.port + path);
        HttpURLConnection c = (HttpURLConnection) u.openConnection(java.net.Proxy.NO_PROXY);
        c.setConnectTimeout(8000);
        c.setReadTimeout(timeout);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "orOS-Android");
        if (c instanceof HttpsURLConnection) {
            HttpsURLConnection h = (HttpsURLConnection) c;
            try {
                SSLContext ctx = SSLContext.getInstance("TLS");
                ctx.init(null, new TrustManager[]{new Pinned(d.fp)}, new SecureRandom());
                h.setSSLSocketFactory(ctx.getSocketFactory());
            } catch (Exception e) { throw new IOException("tls"); }
            h.setHostnameVerifier((host, session) -> true);   // the certificate itself is pinned by its SHA-256
        }
        return c;
    }

    private Reply request(Device d, String method, String path, byte[] body, int timeout) throws IOException {
        HttpURLConnection c = open(d, path, timeout);
        try {
            c.setRequestMethod(method);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream o = c.getOutputStream()) { o.write(body); }
            }
            return reply(c);
        } catch (javax.net.ssl.SSLException e) {
            if (pinFailed(e)) throw new FingerprintException();
            throw e;
        } finally {
            c.disconnect();
        }
    }

    private Reply upload(Device d, String path, InputStream in, long size, Progress p) throws IOException {
        HttpURLConnection c = open(d, path, 120000);
        try {
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/octet-stream");
            c.setFixedLengthStreamingMode(size);
            try (OutputStream o = c.getOutputStream()) {
                byte[] buf = new byte[65536];
                long done = 0, last = 0;
                int n;
                while (done < size && (n = in.read(buf, 0, (int) Math.min(buf.length, size - done))) > 0) {
                    if (outStop) throw new IOException("stopped");
                    o.write(buf, 0, n);
                    done += n;
                    if (done - last >= 262144) { last = done; p.at(done); }
                }
                if (done != size) throw new IOException("the file changed size");
            }
            return reply(c);
        } catch (javax.net.ssl.SSLException e) {
            if (pinFailed(e)) throw new FingerprintException();
            throw e;
        } finally {
            c.disconnect();
        }
    }

    private static Reply reply(HttpURLConnection c) throws IOException {
        Reply r = new Reply();
        r.status = c.getResponseCode();
        InputStream in = r.status < 400 ? c.getInputStream() : c.getErrorStream();
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        if (in != null) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0 && b.size() < MAX_JSON) b.write(buf, 0, n);
            in.close();
        }
        r.body = new String(b.toByteArray(), StandardCharsets.UTF_8);
        return r;
    }

    /** Trusts exactly the certificate whose SHA-256 is the announced fingerprint (LocalSend's https mode). */
    static final class Pinned implements X509TrustManager {
        private final String want;
        Pinned(String fp) { want = fp.replace(":", "").toLowerCase(Locale.ROOT); }
        @Override public void checkClientTrusted(X509Certificate[] chain, String auth) throws java.security.cert.CertificateException {
            throw new java.security.cert.CertificateException("no client certificates");
        }
        @Override public void checkServerTrusted(X509Certificate[] chain, String auth) throws java.security.cert.CertificateException {
            if (chain == null || chain.length == 0) throw new java.security.cert.CertificateException("fingerprint");
            try {
                String got = hex(MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded()));
                if (!got.equals(want)) throw new java.security.cert.CertificateException("fingerprint");
            } catch (java.security.NoSuchAlgorithmException e) {
                throw new java.security.cert.CertificateException("fingerprint");
            }
        }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }

    // ---------- small helpers (pure; kept like oros-bridge safeRelPath) ----------
    static String clean(String s, int max) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f) continue;
            b.append(c);
        }
        String out = b.toString().trim();
        return out.length() > max ? out.substring(0, max) : out;
    }

    private static final String[] RESERVED = {"CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"};

    /** "a/../b\\c.txt" → "a/b/c.txt": no "..", no hidden or empty parts, at most 8 folders, each part ≤ 120 chars. */
    static String safeName(String name) {
        String[] parts = String.valueOf(name).split("[/\\\\]+");
        List<String> keep = new ArrayList<>();
        for (String p : parts) {
            String c = clean(p, 1000).replaceAll("[<>:\"|?*]", "_").replaceAll("[. ]+$", "");
            if (c.isEmpty() || c.equals(".") || c.equals("..")) continue;
            if (c.startsWith(".")) c = "_" + c.substring(1);
            String up = c.toUpperCase(Locale.ROOT);
            int dot = up.indexOf('.');
            String stem = dot >= 0 ? up.substring(0, dot) : up;
            for (String r : RESERVED) if (stem.equals(r)) { c = "_" + c; break; }
            if (c.length() > 120) {
                int d = c.lastIndexOf('.');
                String ext = d > 0 && c.length() - d <= 16 ? c.substring(d) : "";
                c = c.substring(0, 120 - ext.length()) + ext;
            }
            keep.add(c);
        }
        if (keep.isEmpty()) return "file";
        while (keep.size() > 9) keep.remove(0);        // 8 folders and the name
        StringBuilder b = new StringBuilder();
        for (String k : keep) { if (b.length() > 0) b.append('/'); b.append(k); }
        return b.toString();
    }

    static boolean privateV4(InetAddress a) {
        if (!(a instanceof Inet4Address)) return false;
        return a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isLoopbackAddress()
                || ((a.getAddress()[0] & 0xff) == 100 && (a.getAddress()[1] & 0xc0) == 64);   // 100.64/10 (some hotspots)
    }

    /** This phone's private IPv4 address on Wi-Fi (or a hotspot), or null. */
    static String wifiAddress() {
        try {
            Enumeration<NetworkInterface> e = NetworkInterface.getNetworkInterfaces();
            while (e != null && e.hasMoreElements()) {
                NetworkInterface ni = e.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> as = ni.getInetAddresses();
                while (as.hasMoreElements()) {
                    InetAddress a = as.nextElement();
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) return a.getHostAddress();
                }
            }
        } catch (IOException e) { /* none */ }
        return null;
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format(Locale.ROOT, "%02x", x & 0xff));
        return s.toString();
    }
    private static String randomHex(int bytes) {
        byte[] b = new byte[bytes];
        new SecureRandom().nextBytes(b);
        return hex(b);
    }
    private static void closeQuiet(java.io.Closeable c) { if (c != null) try { c.close(); } catch (IOException e) { /* closed */ } }
    private static boolean pinFailed(Throwable e) {
        for (int i = 0; e != null && i < 8; i++, e = e.getCause()) if (String.valueOf(e.getMessage()).contains("fingerprint")) return true;
        return false;
    }
}
