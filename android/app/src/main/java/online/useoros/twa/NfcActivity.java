package online.useoros.twa;

import android.app.Activity;
import android.net.Uri;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.regex.Pattern;

/**
 * Passwords: read a contactless card's number and expiry (PW-K6,
 * BR-PHONE v15). Opened by the page from a tap in the card editor
 * ("intent://card?n=…#Intent;scheme=oros-nfc;…"), like BioActivity:
 * it acts only on the request the page announced over the bridge with
 * the same one-time n ({t:"nfc", op:"want", n}). It shows "Hold the
 * card to the back of the phone", turns on Android's reader mode for
 * this screen only, reads with Emv (no payment, no cryptogram), and
 * answers over the bridge {t:"nfc", op:"card", n, num, exp, name} or
 * {t:"nfc", op:"fail", n, code: no-nfc | off | cancel | timeout |
 * unread}. Nothing is kept or logged; the page fills the editor and
 * saves only when the person presses Save.
 */
public class NfcActivity extends Activity {
    private static final Pattern NONCE = Pattern.compile("[0-9a-f]{32}");
    private static final long WANT_MS = 60_000, WAIT_MS = 60_000;
    private static final int WAIT_TRIES = 20;
    private static String wantN;
    private static long wantAt;

    /** {op:"want"} from the page: replaces any earlier one. */
    static synchronized boolean announce(String n) {
        if (n == null || !NONCE.matcher(n).matches()) return false;
        wantN = n;
        wantAt = System.currentTimeMillis();
        return true;
    }

    private static synchronized boolean take(String n) {
        boolean ok = n != null && n.equals(wantN) && System.currentTimeMillis() - wantAt <= WANT_MS;
        if (n != null && n.equals(wantN)) wantN = null;
        return ok;
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private NfcAdapter nfc;
    private TextView text;
    private boolean answered, reading;
    private String n;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent().getData();
        n = data != null && "card".equals(data.getHost()) ? data.getQueryParameter("n") : null;
        if (n == null) { finish(); return; }
        await(0);
    }

    private void await(int tries) {
        if (take(n)) { start(); return; }
        if (tries >= WAIT_TRIES) { answered = true; finish(); return; }   // nothing announced: not from orOS
        main.postDelayed(() -> await(tries + 1), 100);
    }

    private void start() {
        nfc = NfcAdapter.getDefaultAdapter(this);
        if (nfc == null) { fail("no-nfc"); return; }
        if (!nfc.isEnabled()) { fail("off"); return; }
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView title = new TextView(this);
        title.setText(R.string.nfc_title);
        title.setTextSize(20);
        text = new TextView(this);
        text.setText(R.string.nfc_hold);
        text.setTextSize(16);
        text.setPadding(0, pad / 2, 0, pad / 2);
        Button cancel = new Button(this);
        cancel.setText(R.string.nfc_cancel);
        cancel.setOnClickListener(v -> fail("cancel"));
        box.addView(title);
        box.addView(text);
        box.addView(cancel);
        setContentView(box);
        setFinishOnTouchOutside(false);
        reader(true);
        main.postDelayed(() -> fail("timeout"), WAIT_MS);
    }

    private void reader(boolean on) {
        if (nfc == null || answered) return;
        try {
            if (on) {
                Bundle opts = new Bundle();
                opts.putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250);
                nfc.enableReaderMode(this, this::onTag,
                        NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK, opts);
            } else {
                nfc.disableReaderMode(this);
            }
        } catch (RuntimeException ignored) {
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (text != null) reader(true);
    }

    @Override
    protected void onPause() {
        reader(false);
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        fail("cancel");
    }

    /** Reader mode's thread: one card at a time. */
    private void onTag(Tag tag) {
        if (answered || reading) return;
        IsoDep iso = IsoDep.get(tag);
        if (iso == null) { status(R.string.nfc_not_card); return; }
        reading = true;
        status(R.string.nfc_reading);
        Emv.Result r = null;
        try {
            iso.connect();
            iso.setTimeout(3000);
            r = Emv.read(iso::transceive);
        } catch (Exception e) {
            r = null;
        } finally {
            try { iso.close(); } catch (Exception ignored) { }
        }
        final Emv.Result res = r;
        main.post(() -> {
            reading = false;
            if (res == null) { status(R.string.nfc_again); return; }
            answer(res);
        });
    }

    private void status(int id) {
        main.post(() -> { if (text != null && !answered) text.setText(id); });
    }

    private void answer(Emv.Result r) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "nfc");
            o.put("op", "card");
            o.put("n", n);
            o.put("num", r.num);
            if (r.exp != null) o.put("exp", r.exp);
            if (r.name != null) o.put("name", r.name);
        } catch (JSONException ignored) {
        }
        send(o);
    }

    private void fail(String code) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "nfc");
            o.put("op", "fail");
            o.put("n", n);
            o.put("code", code);
        } catch (JSONException ignored) {
        }
        send(o);
    }

    private void send(JSONObject o) {
        if (answered) return;
        reader(false);
        answered = true;
        main.removeCallbacksAndMessages(null);
        OrosApp.bridge(this).sendBio(o);
        finish();
    }
}
