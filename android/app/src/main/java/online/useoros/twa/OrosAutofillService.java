package online.useoros.twa;

import android.app.PendingIntent;
import android.app.assist.AssistStructure;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Build;
import android.os.CancellationSignal;
import android.service.autofill.AutofillService;
import android.service.autofill.Dataset;
import android.service.autofill.FillCallback;
import android.service.autofill.FillContext;
import android.service.autofill.FillRequest;
import android.service.autofill.FillResponse;
import android.service.autofill.SaveCallback;
import android.service.autofill.SaveInfo;
import android.service.autofill.SaveRequest;
import android.text.InputType;
import android.util.Log;
import android.util.Pair;
import android.view.View;
import android.view.ViewStructure;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillValue;
import android.widget.RemoteViews;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Passwords autofill on the phone (PW-AF2, Bible "Phone autofill").
 * Chosen by the person in Android Settings › Passwords › Autofill
 * service. On a form it reads only the "names" list (AfVault: titles,
 * user names, sites, apps; no secrets) to decide what to suggest; every
 * suggestion is locked: a tap opens AfAuthActivity (fingerprint, face
 * or screen lock), which opens the values and fills just that entry.
 * Suggests nothing when autofill is off in orOS and nothing in orOS
 * itself. A login or 2FA screen always ends with a locked "Search"
 * (2FA codes only on a code screen); with nothing saved for the app
 * or page, entries whose title or sites name it are offered as
 * "Matches by name" and filled only after the person confirms.
 * Saving (PW-AF3): with autofill on, a form with a password field also
 * carries a SaveInfo, so Android asks "Save to orOS Passwords?" after
 * the person signs in or signs up. A yes seals the login (AfVault
 * queueSave), opens orOS, and the page shows it in the Passwords
 * editor; it is stored in the vault only when the person presses Save.
 * A strong password (PW-AF9): a sign-up or new-password field (the
 * page's autocomplete="new-password", Android's newPassword hint)
 * gets "Use a strong password" first, a value made here
 * (AfMatch.strongPassword, SecureRandom) that fills the new-password
 * fields of the form at once, with no unlock (it is not from the
 * vault); the form's SaveInfo then offers to save it after the sign-up.
 */
public class OrosAutofillService extends AutofillService {
    private static final String TAG = "orOS/Autofill";
    static final int MAX_SUGGEST = 6;

    /** One field of the form. */
    static final class Field {
        final AutofillId id;
        int kind;
        int maxLen;          // the page's maxlength, 0: none (PW-AF9)
        String value = "";
        Field(AutofillId id, int kind) {
            this.id = id;
            this.kind = kind;
        }
    }

    /** What the form is: its fields, the app, and (in a known browser) the page. */
    static final class Form {
        final List<Field> fields = new ArrayList<>();
        final List<Field> all = new ArrayList<>();   // with new-password fields, for saving
        String pkg = "", scheme, host, port = "";
        boolean browser;

        boolean has(int kind) {
            for (Field f : fields) if (f.kind == kind) return true;
            return false;
        }
        boolean any(int what) {   // 1 login, 2 card, 3 person, 4 document number
            for (Field f : fields) {
                if (what == 1 && AfMatch.isLogin(f.kind)) return true;
                if (what == 2 && AfMatch.isCard(f.kind)) return true;
                if (what == 3 && AfMatch.isPerson(f.kind)) return true;
                if (what == 4 && AfMatch.isDoc(f.kind)) return true;
            }
            return false;
        }
    }

    @Override
    public void onFillRequest(FillRequest request, CancellationSignal cancel, FillCallback callback) {
        try {
            List<FillContext> ctx = request.getFillContexts();
            AssistStructure st = ctx.get(ctx.size() - 1).getStructure();
            Form form = parse(st);
            callback.onSuccess(respond(form));
        } catch (Exception e) {
            Log.w(TAG, "fill request: " + e);
            callback.onSuccess(null);
        }
    }

    @Override
    public void onSaveRequest(SaveRequest request, SaveCallback callback) {
        try {
            List<FillContext> ctx = request.getFillContexts();
            Form form = parse(ctx.get(ctx.size() - 1).getStructure());
            String user = value(form, AfMatch.USER);
            // a sign-in in two steps: the user name was on the screen before
            for (int i = ctx.size() - 2; user.isEmpty() && i >= 0; i--) {
                Form earlier = parse(ctx.get(i).getStructure());
                if (earlier.pkg.equals(form.pkg) && (earlier.host == null ? form.host == null : earlier.host.equals(form.host))) {
                    user = value(earlier, AfMatch.USER);
                }
            }
            JSONObject item = saveItem(form, user);
            if (item == null) {
                callback.onSuccess();
                return;
            }
            AfVault.queueSave(this, item);
            OrosApp.bridge(this).sendSaves();    // at once when orOS is running
            if (Build.VERSION.SDK_INT >= 28) {
                Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
                if (open != null) {
                    open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    IntentSender go = PendingIntent.getActivity(this, 7200, open,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE).getIntentSender();
                    callback.onSuccess(go);
                    return;
                }
            }
            Toast.makeText(this, R.string.af_save_later, Toast.LENGTH_LONG).show();
            callback.onSuccess();
        } catch (Exception e) {
            Log.w(TAG, "save request: " + e);
            callback.onFailure(getString(R.string.af_save_failed));
        }
    }

    /** The first non-empty value of a kind (USER falls back to EMAIL). */
    private static String value(Form f, int kind) {
        for (Field x : f.all) if (x.kind == kind && !x.value.isEmpty()) return x.value.trim();
        if (kind == AfMatch.USER) for (Field x : f.all) if (x.kind == AfMatch.EMAIL && !x.value.isEmpty()) return x.value.trim();
        return "";
    }

    /** {url|app, user, pw, title} for the page, or null. */
    private JSONObject saveItem(Form f, String user) throws Exception {
        List<Integer> kinds = new ArrayList<>();
        List<String> values = new ArrayList<>();
        for (Field x : f.all) {
            if ((x.kind == AfMatch.PASS || x.kind == AfMatch.NEW_PASS) && !x.value.isEmpty()) {
                kinds.add(x.kind);
                values.add(x.value);
            }
        }
        int k = AfMatch.pickPassword(kinds, values);
        if (k < 0 || f.pkg.equals(getPackageName())) return null;
        JSONObject o = new JSONObject();
        if (f.browser) {
            if (f.host == null || f.host.isEmpty() || f.host.equals("useoros.online")) return null;
            String sc = f.scheme == null ? "https" : f.scheme.toLowerCase(java.util.Locale.ROOT);
            if (!sc.equals("https") && !sc.equals("http")) return null;
            o.put("url", sc + "://" + f.host);
            o.put("title", f.host);
        } else {
            if (f.pkg.isEmpty()) return null;
            o.put("app", f.pkg);
            o.put("title", appLabel(f.pkg));
        }
        o.put("user", user.length() > 512 ? user.substring(0, 512) : user);
        String pw = values.get(k);
        o.put("pw", pw.length() > 4096 ? pw.substring(0, 4096) : pw);
        return o;
    }

    private String appLabel(String pkg) {
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)));
        } catch (Exception e) {
            return pkg;
        }
    }

    // ---- the form ----
    static Form parse(AssistStructure st) {
        Form f = new Form();
        f.pkg = st.getActivityComponent() != null ? st.getActivityComponent().getPackageName() : "";
        f.browser = AfMatch.BROWSERS.contains(f.pkg);
        List<Field> plain = new ArrayList<>();   // text fields with no kind yet, in order
        for (int i = 0; i < st.getWindowNodeCount(); i++) walk(st.getWindowNodeAt(i).getRootViewNode(), f, plain);
        // a login form without a user-name field: the text field just
        // before the first password field; an e-mail field counts too
        if (f.has(AfMatch.PASS) && !f.has(AfMatch.USER)) {
            Field email = null;
            for (Field x : f.fields) if (x.kind == AfMatch.EMAIL) { email = x; break; }
            if (email != null) email.kind = AfMatch.USER;
            else {
                Field before = null;
                for (Field x : f.fields) {
                    if (x.kind == AfMatch.PASS) break;
                    if (plain.contains(x)) before = x;
                }
                if (before != null) before.kind = AfMatch.USER;
            }
        }
        // "Security code" with no card fields around it is a 2FA code
        // (PayPal, banks), not a card's CVV
        boolean card = false;
        for (Field x : f.fields) if (AfMatch.isCard(x.kind) && x.kind != AfMatch.CVV) card = true;
        if (!card) for (Field x : f.fields) if (x.kind == AfMatch.CVV) x.kind = AfMatch.OTP;
        f.all.addAll(f.fields);
        List<Field> keep = new ArrayList<>();
        for (Field x : f.fields) if (x.kind != AfMatch.NONE && x.kind != AfMatch.NEW_PASS) keep.add(x);
        f.fields.clear();
        f.fields.addAll(keep);
        return f;
    }

    private static void walk(AssistStructure.ViewNode n, Form f, List<Field> plain) {
        if (n == null) return;
        if (n.getVisibility() != View.VISIBLE) return;
        if (f.host == null && n.getWebDomain() != null && !n.getWebDomain().isEmpty()) {
            f.host = AfMatch.host(n.getWebDomain());
            if (Build.VERSION.SDK_INT >= 28) f.scheme = n.getWebScheme();
        }
        AutofillId id = n.getAutofillId();
        if (id != null && n.getAutofillType() == View.AUTOFILL_TYPE_TEXT && n.isEnabled()) {
            int kind = kindOf(n);
            if (kind != -1) {
                Field fl = new Field(id, kind);
                fl.maxLen = maxLength(n);
                AutofillValue v = n.getAutofillValue();
                if (v != null && v.isText() && v.getTextValue() != null) fl.value = v.getTextValue().toString();
                f.fields.add(fl);
                if (kind == AfMatch.NONE) plain.add(fl);
            }
        }
        for (int i = 0; i < n.getChildCount(); i++) walk(n.getChildAt(i), f, plain);
    }

    /** The HTML maxlength of a web field, else Android's own limit; 0: none. */
    static int maxLength(AssistStructure.ViewNode n) {
        ViewStructure.HtmlInfo html = n.getHtmlInfo();
        if (html != null && html.getAttributes() != null) for (Pair<String, String> a : html.getAttributes()) {
            if (a == null || a.first == null || !"maxlength".equalsIgnoreCase(a.first)) continue;
            try {
                int v = Integer.parseInt(String.valueOf(a.second).trim());
                if (v > 0) return v;
            } catch (NumberFormatException e) { /* not a number */ }
        }
        return Build.VERSION.SDK_INT >= 28 && n.getMaxTextLength() > 0 ? n.getMaxTextLength() : 0;
    }

    /** -1: not a fillable field (hidden, a search box…). */
    static int kindOf(AssistStructure.ViewNode n) {
        String type = null, ac = null, words = "";
        ViewStructure.HtmlInfo html = n.getHtmlInfo();
        if (html != null) {
            if (!"input".equalsIgnoreCase(html.getTag()) && !"textarea".equalsIgnoreCase(html.getTag())) return -1;
            List<Pair<String, String>> attrs = html.getAttributes();
            if (attrs != null) for (Pair<String, String> a : attrs) {
                if (a == null || a.first == null) continue;
                String k = a.first.toLowerCase(java.util.Locale.ROOT);
                if (k.equals("type")) type = a.second;
                else if (k.equals("autocomplete")) ac = a.second;
                else if (k.equals("name") || k.equals("id") || k.equals("placeholder") || k.equals("label") || k.equals("aria-label")) words += " " + a.second;
            }
            if (type != null && type.toLowerCase(java.util.Locale.ROOT).matches("hidden|search|submit|button|checkbox|radio|file|image|reset|range|color")) return -1;
        }
        String[] hints = n.getAutofillHints();
        if (hints != null) for (String h : hints) {
            int k = AfMatch.fromHint(h);
            if (k != AfMatch.NONE) return k;
        }
        int k = AfMatch.fromAutocomplete(ac);
        if (k != AfMatch.NONE) return k;
        if ("off".equalsIgnoreCase(ac) && type == null) { /* still guessed below */ }
        int it = n.getInputType();
        int cls = it & InputType.TYPE_MASK_CLASS, var = it & InputType.TYPE_MASK_VARIATION;
        boolean pw = (type != null && type.equalsIgnoreCase("password"))
                || (cls == InputType.TYPE_CLASS_TEXT && (var == InputType.TYPE_TEXT_VARIATION_PASSWORD
                    || var == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD || var == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD))
                || (cls == InputType.TYPE_CLASS_NUMBER && var == InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        if (n.getIdEntry() != null) words += " " + n.getIdEntry();
        if (n.getHint() != null) words += " " + n.getHint();
        if (n.getContentDescription() != null) words += " " + n.getContentDescription();
        int byText = AfMatch.fromText(words);
        if (pw) return byText == AfMatch.CVV || byText == AfMatch.OTP ? byText : AfMatch.PASS;
        if (byText == AfMatch.NONE && cls == InputType.TYPE_CLASS_TEXT
                && (var == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS || var == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS)) return AfMatch.EMAIL;
        return byText;
    }

    // ---- suggestions ----
    private FillResponse respond(Form form) {
        if (form.all.isEmpty()) return null;
        if (form.pkg.equals(getPackageName())) return null;          // never inside orOS itself
        if (form.browser && form.host != null && form.host.equals("useoros.online")) return null;
        if (!AfVault.stored(this)) return null;                      // autofill is off in orOS
        JSONArray names;
        try {
            names = AfVault.names(this);
        } catch (Exception e) {
            Log.w(TAG, "names: " + e);
            names = null;
        }
        if (names == null) names = new JSONArray();                  // nothing to suggest; saving still works
        String webPort = form.port;
        boolean wantLogin = form.any(1), wantCard = form.any(2), wantPerson = form.any(3), wantDoc = false;
        boolean otpOnly = wantLogin && form.has(AfMatch.OTP) && !form.has(AfMatch.USER) && !form.has(AfMatch.PASS);
        if (form.browser && (form.host == null || form.host.isEmpty())) wantLogin = false;   // a page we cannot name
        String linkKey = linkKey(form);
        JSONArray links = linkKey == null ? new JSONArray() : AfVault.links(this, linkKey);
        // the words that name this app or page, for "matches by name"
        java.util.Set<String> words = form.browser ? AfMatch.nameWords(null, null, form.host)
                : AfMatch.nameWords(form.pkg, appLabel(form.pkg), null);
        List<JSONObject> exact = new ArrayList<>(), sub = new ArrayList<>(), guess = new ArrayList<>(),
                cards = new ArrayList<>(), people = new ArrayList<>();
        for (int i = 0; i < names.length(); i++) {
            JSONObject e = names.optJSONObject(i);
            if (e == null) continue;
            String k = e.optString("k");
            if (k.equals("login") || k.equals("otp")) {
                if (!wantLogin || (otpOnly && e.optInt("o") != 1)) continue;
                int score = score(e, form, webPort, links);
                if (score == 2) exact.add(e);
                else if (score == 1) sub.add(e);
                else if (AfMatch.names(nameText(e), words)) guess.add(e);
            } else if (k.equals("card") && wantCard) cards.add(e);
            else if ((k.equals("identity") || k.equals("address")) && wantPerson) people.add(e);
            if ((k.equals("identity") || k.equals("doc")) && form.any(4)) wantDoc = true;
        }
        FillResponse.Builder r = new FillResponse.Builder();
        // the last places are "Search" and "Choose a document number"
        int n = 0, room = MAX_SUGGEST - (wantLogin ? 1 : 0) - (wantDoc ? 1 : 0);
        // PW-AF9: a sign-up or new password first: "Use a strong password"
        Dataset gen = strongDataset(form);
        if (gen != null) { r.addDataset(gen); n++; room--; }
        List<JSONObject> sure = new ArrayList<>(exact);
        sure.addAll(sub);
        for (JSONObject e : sure) {
            if (n >= room) break;
            Dataset d = dataset(form, e.optString("i"), e.optString("t"), e.optString("s"), e.optString("k"), FILL, n, null, otpOnly);
            if (d != null) { r.addDataset(d); n++; }
        }
        // matches by name only when nothing is saved for this place;
        // the person confirms the match before anything is filled
        ArrayList<String> guessIds = new ArrayList<>();
        for (JSONObject e : guess) guessIds.add(e.optString("i"));
        if (sure.isEmpty()) for (JSONObject e : guess) {
            if (n >= room) break;
            String s = e.optString("s");
            String line = getString(R.string.af_guess) + (s.isEmpty() ? "" : " · " + s);
            Dataset d = dataset(form, e.optString("i"), e.optString("t"), line, e.optString("k"), CONFIRM, n, null, otpOnly);
            if (d != null) { r.addDataset(d); n++; }
        }
        List<JSONObject> other = new ArrayList<>(cards);
        other.addAll(people);
        for (JSONObject e : other) {
            if (n >= room) break;
            Dataset d = dataset(form, e.optString("i"), e.optString("t"), e.optString("s"), e.optString("k"), FILL, n, null, otpOnly);
            if (d != null) { r.addDataset(d); n++; }
        }
        // Always last on a login or 2FA screen: one locked "Search",
        // a list of every login (2FA codes only on a code screen) with a
        // search box, the name matches first.
        if (wantLogin) {
            Dataset d = dataset(form, "", getString(otpOnly ? R.string.af_pick_otp : R.string.af_pick), "", "login", PICK, n, guessIds, otpOnly);
            if (d != null) { r.addDataset(d); n++; }
        }
        // PW-AF6: tax number, IBAN, ID card or passport number: never a
        // suggestion of their own; one locked "Choose from orOS" where
        // the person picks the identity by hand after unlocking.
        if (wantDoc) {
            Dataset d = dataset(form, "", getString(R.string.af_pick_doc), "", "doc", PICK, n, null, false);
            if (d != null) { r.addDataset(d); n++; }
        }
        boolean save = addSave(r, form);
        return n > 0 || save ? r.build() : null;
    }

    /** PW-AF9: one dataset that fills every new-password field of the
     *  form with the same strong password, shown in the suggestion (only
     *  the person sees it; nothing of the vault is used or needed). */
    private Dataset strongDataset(Form form) {
        List<AutofillId> ids = new ArrayList<>();
        int max = 0;
        for (Field x : form.all) if (x.kind == AfMatch.NEW_PASS) {
            ids.add(x.id);
            if (x.maxLen > 0 && (max == 0 || x.maxLen < max)) max = x.maxLen;
        }
        if (ids.isEmpty()) return null;
        if (form.browser ? form.host == null || form.host.isEmpty() : form.pkg.isEmpty()) return null;
        String pw = AfMatch.strongPassword(RANDOM, max);
        if (pw == null) return null;
        RemoteViews p = new RemoteViews(getPackageName(), R.layout.af_item);
        p.setTextViewText(R.id.af_title, getString(R.string.af_gen));
        p.setTextViewText(R.id.af_sub, pw);
        p.setViewVisibility(R.id.af_sub, View.VISIBLE);
        Dataset.Builder b = new Dataset.Builder(p);
        for (AutofillId a : ids) b.setValue(a, AutofillValue.forText(pw), p);
        return b.build();
    }
    private static final java.security.SecureRandom RANDOM = new java.security.SecureRandom();

    /** Where a link made on this phone is kept: the app's package, or
     *  "web:" and the page's exact host in a known browser. */
    static String linkKey(Form form) {
        if (form.browser) return form.host == null || form.host.isEmpty() ? null : "web:" + form.host;
        return form.pkg.isEmpty() ? null : form.pkg;
    }

    /** An entry's title and the domain words of its sites. */
    private static String nameText(JSONObject e) {
        StringBuilder b = new StringBuilder(e.optString("t"));
        JSONArray w = e.optJSONArray("w");
        if (w != null) for (int i = 0; i < w.length(); i++) {
            String[] a = AfMatch.site(w.optString(i));
            if (a != null) b.append(' ').append(AfMatch.domainWord(a[1]));
        }
        return b.toString();
    }

    /** PW-AF3: Android offers "Save to orOS Passwords?" after a form
     *  with a password field (also a new-password one) is sent. */
    private boolean addSave(FillResponse.Builder r, Form form) {
        List<AutofillId> pass = new ArrayList<>(), user = new ArrayList<>();
        for (Field x : form.all) {
            if (x.kind == AfMatch.PASS || x.kind == AfMatch.NEW_PASS) pass.add(x.id);
            else if (x.kind == AfMatch.USER || x.kind == AfMatch.EMAIL) user.add(x.id);
        }
        if (pass.isEmpty()) return false;
        if (form.browser ? form.host == null : form.pkg.isEmpty()) return false;
        int type = SaveInfo.SAVE_DATA_TYPE_PASSWORD | (user.isEmpty() ? 0 : SaveInfo.SAVE_DATA_TYPE_USERNAME);
        SaveInfo.Builder b = new SaveInfo.Builder(type, pass.toArray(new AutofillId[0]));
        if (!user.isEmpty()) b.setOptionalIds(user.toArray(new AutofillId[0]));
        b.setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE);
        b.setDescription(getString(R.string.af_save_desc));
        r.setSaveInfo(b.build());
        return true;
    }

    /** 2: the exact host, a linked app or page, 1: a sub-domain, 0: no. */
    private static int score(JSONObject e, Form form, String port, JSONArray links) {
        if (form.browser) {
            if (form.host == null) return 0;
            for (int i = 0; i < links.length(); i++) if (e.optString("i").equals(links.optString(i))) return 2;
            JSONArray w = e.optJSONArray("w");
            int best = 0;
            if (w != null) for (int i = 0; i < w.length(); i++) {
                String s = w.optString(i);
                if (!AfMatch.fits(s, form.scheme, form.host, port)) continue;
                String[] a = AfMatch.site(s);
                best = Math.max(best, a != null && a[1].equals(form.host) ? 2 : 1);
            }
            return best;
        }
        JSONArray a = e.optJSONArray("a");
        if (a != null) for (int i = 0; i < a.length(); i++) if (form.pkg.equals(a.optString(i))) return 2;
        for (int i = 0; i < links.length(); i++) if (e.optString("i").equals(links.optString(i))) return 2;
        return 0;
    }

    static final int FILL = 0, CONFIRM = 1, PICK = 2;

    /** mode FILL: this entry; CONFIRM: this entry after "Use it?" (a
     *  match by name); PICK: the search list. */
    private Dataset dataset(Form form, String id, String title, String sub, String kind, int mode, int n,
                            ArrayList<String> guess, boolean otpOnly) {
        ArrayList<AutofillId> ids = new ArrayList<>();
        int[] kinds = new int[form.fields.size()];
        int c = 0;
        for (Field f : form.fields) {
            boolean ok = kind.equals("card") ? AfMatch.isCard(f.kind)
                    : (kind.equals("identity") || kind.equals("address")) ? AfMatch.isPerson(f.kind)
                    : kind.equals("doc") ? AfMatch.isDoc(f.kind)
                    : AfMatch.isLogin(f.kind);
            if (!ok) continue;
            ids.add(f.id);
            kinds[c++] = f.kind;
        }
        if (ids.isEmpty()) return null;
        RemoteViews p = new RemoteViews(getPackageName(), R.layout.af_item);
        p.setTextViewText(R.id.af_title, title.isEmpty() ? "orOS" : title);
        p.setTextViewText(R.id.af_sub, sub);
        p.setViewVisibility(R.id.af_sub, sub.isEmpty() ? View.GONE : View.VISIBLE);
        Intent i = new Intent(this, AfAuthActivity.class)
                .putExtra(AfAuthActivity.X_ID, id)
                .putExtra(AfAuthActivity.X_PICK, mode == PICK)
                .putExtra(AfAuthActivity.X_CONFIRM, mode == CONFIRM)
                .putExtra(AfAuthActivity.X_OTP, otpOnly)
                .putExtra(AfAuthActivity.X_DOC, kind.equals("doc"))
                .putExtra(AfAuthActivity.X_PKG, form.pkg)
                .putExtra(AfAuthActivity.X_HOST, form.browser && form.host != null ? form.host : "")
                .putExtra(AfAuthActivity.X_LINK, linkKey(form))
                .putStringArrayListExtra(AfAuthActivity.X_GUESS, guess != null ? guess : new ArrayList<>())
                .putExtra(AfAuthActivity.X_BROWSER, form.browser)
                .putExtra(AfAuthActivity.X_KINDS, java.util.Arrays.copyOf(kinds, c))
                .putParcelableArrayListExtra(AfAuthActivity.X_IDS, ids);
        int flags = PendingIntent.FLAG_CANCEL_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        IntentSender auth = PendingIntent.getActivity(this, 7100 + n, i, flags).getIntentSender();
        Dataset.Builder b = new Dataset.Builder(p);
        for (AutofillId a : ids) b.setValue(a, null, p);
        b.setAuthentication(auth);
        return b.build();
    }
}
