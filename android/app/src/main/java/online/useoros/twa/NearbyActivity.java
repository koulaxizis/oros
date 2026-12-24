package online.useoros.twa;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.text.InputType;
import android.text.format.Formatter;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * "Files nearby" on the phone (ΑΥΤ-7 wave 3, NEAR-A): the screen that
 * runs {@link Nearby} while it is open. Opened from orOS Transfer ›
 * Nearby ("intent://open#Intent;scheme=oros-near;…") or from Android's
 * share sheet ("orOS Nearby" with the shared files already chosen).
 * Lists LocalSend devices on the same Wi-Fi, sends the chosen files to
 * the one tapped, and asks before anything comes in. The orOS app only.
 */
public class NearbyActivity extends Activity implements Nearby.Listener {
    private static final int PICK = 1;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final List<Nearby.Out> chosen = new ArrayList<>();
    private Nearby nb;
    private TextView status, what, progressText, none;
    private LinearLayout list;
    private EditText pin;
    private ProgressBar bar;
    private Button stop, pick;
    private boolean sending;
    private AlertDialog askDialog;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (!PhoneBridge.FULL) { finish(); return; }
        setTitle(R.string.nb_title);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);   // transfers stop when the screen goes off
        build();
        take(getIntent());
        nb = new Nearby(this, this);
        if (nb.start()) status.setText(getString(R.string.nb_on, nb.alias()));
        if (Nearby.wifiAddress() == null) status.setText(R.string.nb_wifi);
        showChosen();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        take(intent);
        showChosen();
    }

    @Override
    protected void onDestroy() {
        if (nb != null) nb.stop();
        if (askDialog != null) askDialog.dismiss();
        super.onDestroy();
    }

    // ---------- the screen (built in code, follows the system theme) ----------
    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private TextView text(LinearLayout into, CharSequence s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
        t.setPadding(0, dp(6), 0, dp(6));
        into.addView(t);
        return t;
    }

    private void build() {
        ScrollView sv = new ScrollView(this);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(18), dp(16), dp(18), dp(24));
        sv.addView(col);
        text(col, getString(R.string.nb_title), 22, true);
        text(col, getString(R.string.nb_intro), 15, false);
        status = text(col, "", 15, true);
        pick = new Button(this);
        pick.setText(R.string.nb_pick);
        pick.setOnClickListener(v -> {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try { startActivityForResult(i, PICK); } catch (android.content.ActivityNotFoundException e) { /* no picker */ }
        });
        col.addView(pick);
        what = text(col, "", 15, false);
        pin = new EditText(this);
        pin.setHint(R.string.nb_pin);
        pin.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        pin.setVisibility(View.GONE);
        col.addView(pin);
        text(col, getString(R.string.nb_devices), 17, true);
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        col.addView(list);
        none = text(col, getString(R.string.nb_none), 14, false);
        Button again = new Button(this);
        again.setText(R.string.nb_again);
        again.setOnClickListener(v -> { if (nb != null) nb.announce(); });
        col.addView(again);
        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        bar.setVisibility(View.GONE);
        col.addView(bar);
        progressText = text(col, "", 14, false);
        stop = new Button(this);
        stop.setText(R.string.nb_stop);
        stop.setVisibility(View.GONE);
        stop.setOnClickListener(v -> { if (nb != null) nb.cancelSend(); });
        col.addView(stop);
        text(col, getString(R.string.nb_where), 13, false);
        setContentView(sv);
    }

    // ---------- files to send ----------
    private void take(Intent i) {
        if (i == null) return;
        String a = i.getAction();
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(a)) {
            Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
            ArrayList<Uri> us = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (us != null) uris.addAll(us);
        }
        if (!uris.isEmpty()) { chosen.clear(); add(uris); }
    }

    private void add(List<Uri> uris) {
        for (Uri u : uris) {
            if (chosen.size() >= Nearby.MAX_FILES) break;
            if (u == null || !"content".equals(u.getScheme())) continue;   // never a file:// path of this app
            String name = null;
            long size = -1;
            try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    name = c.getString(0);
                    if (!c.isNull(1)) size = c.getLong(1);
                }
            } catch (RuntimeException e) { continue; }
            if (name == null || size < 0) continue;
            chosen.add(new Nearby.Out(u, Nearby.clean(name, 255), getContentResolver().getType(u), size));
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != PICK || res != RESULT_OK || data == null) return;
        List<Uri> uris = new ArrayList<>();
        ClipData cd = data.getClipData();
        if (cd != null) for (int i = 0; i < cd.getItemCount(); i++) uris.add(cd.getItemAt(i).getUri());
        else if (data.getData() != null) uris.add(data.getData());
        chosen.clear();
        add(uris);
        showChosen();
        showDevices(nb != null ? nb.devices() : new ArrayList<>());
    }

    private long total() { long t = 0; for (Nearby.Out o : chosen) t += o.size; return t; }

    private void showChosen() {
        if (what == null) return;
        what.setText(chosen.isEmpty() ? getString(R.string.nb_choose)
                : getResources().getQuantityString(R.plurals.nb_chosen, chosen.size(), chosen.size(), Formatter.formatShortFileSize(this, total())));
    }

    // ---------- Nearby.Listener (any thread) ----------
    @Override public void devices(final List<Nearby.Device> l) { ui.post(() -> showDevices(l)); }

    private void showDevices(List<Nearby.Device> l) {
        list.removeAllViews();
        none.setVisibility(l.isEmpty() ? View.VISIBLE : View.GONE);
        for (final Nearby.Device d : l) {
            Button b = new Button(this);
            b.setAllCaps(false);
            b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            b.setText(d.model.isEmpty() ? d.alias : d.alias + " · " + d.model);
            b.setEnabled(!chosen.isEmpty() && !sending);
            b.setOnClickListener(v -> go(d));
            list.addView(b);
        }
    }

    private void go(Nearby.Device d) {
        if (chosen.isEmpty() || sending || nb == null) return;
        sending = true;
        bar.setProgress(0);
        bar.setVisibility(View.VISIBLE);
        stop.setVisibility(View.VISIBLE);
        progressText.setText(getString(R.string.nb_asking, d.alias));
        showDevices(nb.devices());
        sendTo = d.alias;
        nb.send(d, new ArrayList<>(chosen), pin.getText().toString().trim());
    }
    private String sendTo = "";

    @Override public void sending(final long sent, final long all) {
        ui.post(() -> {
            bar.setProgress(all > 0 ? (int) (sent * 1000 / all) : 1000);
            progressText.setText(getString(R.string.nb_sending, Formatter.formatShortFileSize(this, sent), Formatter.formatShortFileSize(this, all), sendTo));
        });
    }

    @Override public void sent(final String state, final String code, final int n, final int count) {
        ui.post(() -> {
            sending = false;
            bar.setVisibility(View.GONE);
            stop.setVisibility(View.GONE);
            String s;
            if ("declined".equals(state)) s = getString(R.string.nb_declined, sendTo);
            else if ("done".equals(state)) s = n == count ? getString(R.string.nb_sent, sendTo) : getString(R.string.nb_sent_some, n, count, sendTo);
            else if ("pin".equals(code)) { pin.setVisibility(View.VISIBLE); s = getString(R.string.nb_fail_pin, sendTo); }
            else if ("busy".equals(code)) s = getString(R.string.nb_fail_busy, sendTo);
            else if ("fingerprint".equals(code)) s = getString(R.string.nb_fail_fp, sendTo);
            else if ("unreachable".equals(code)) s = getString(R.string.nb_fail_gone, sendTo);
            else s = getString(R.string.nb_fail, sendTo);
            progressText.setText(s);
            if (nb != null) showDevices(nb.devices());
        });
    }

    @Override public void ask(final Nearby.Ask a, final Nearby.Answer answer) {
        ui.post(() -> {
            if (isFinishing()) { answer.give(false); return; }
            StringBuilder names = new StringBuilder();
            for (int i = 0; i < a.files.size() && i < 3; i++) { if (i > 0) names.append(", "); names.append(Nearby.clean(a.files.get(i).name, 120)); }
            if (a.files.size() > 3) names.append(' ').append(getString(R.string.nb_more, a.files.size() - 3));
            String head = getResources().getQuantityString(R.plurals.nb_ask, a.files.size(), a.from, a.files.size(),
                    Formatter.formatShortFileSize(this, a.total));
            final boolean[] given = {false};
            askDialog = new AlertDialog.Builder(this)
                    .setTitle(head)
                    .setMessage(names.toString())
                    .setCancelable(false)
                    .setPositiveButton(R.string.nb_accept, (dlg, w) -> { given[0] = true; answer.give(true); progressText.setText(getString(R.string.nb_receiving, 0, a.files.size(), a.from)); })
                    .setNegativeButton(R.string.nb_decline, (dlg, w) -> { given[0] = true; answer.give(false); })
                    .create();
            askDialog.show();
            final AlertDialog mine = askDialog;
            ui.postDelayed(() -> { if (!given[0] && mine.isShowing()) { mine.dismiss(); answer.give(false); } }, 60000);
            askFrom = a.from;
        });
    }
    private String askFrom = "";

    @Override public void receiving(final String name, final int got, final int count) {
        ui.post(() -> progressText.setText(getString(R.string.nb_receiving, got, count, askFrom)));
    }

    @Override public void received(final int got, final int failed, final boolean cancelled) {
        ui.post(() -> {
            String s = cancelled ? getString(R.string.nb_cancelled, askFrom) : getResources().getQuantityString(R.plurals.nb_received, got, got, askFrom);
            if (failed > 0 && !cancelled) s += " " + getString(R.string.nb_failed, failed);
            progressText.setText(s);
        });
    }

    @Override public void stopped(final String why) {
        ui.post(() -> status.setText(R.string.nb_busy));
    }
}
