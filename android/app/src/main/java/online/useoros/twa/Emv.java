package online.useoros.twa;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;

/**
 * Passwords PW-K6 (BR-PHONE v15): reads a contactless payment card's
 * number and expiry date, the way a card terminal starts a payment,
 * so the person need not type them. Plain Java (no Android), so the
 * steps can be tested with a recorded card: SELECT the payment
 * directory (2PAY.SYS.DDF01), SELECT each application it lists, GET
 * PROCESSING OPTIONS (the processing data the card asks for, filled
 * with neutral terminal values: no amount, no transaction), and READ
 * RECORD over the records it points to, until the card number (5A or
 * the track 2 equivalent 57 / 9F6B) and the expiry (5F24 or track 2)
 * are found. It never asks for a cryptogram (no GENERATE AC), and the
 * security code is not on the chip. The values are never logged.
 */
final class Emv {
    /** One command to the card, its answer (with the status word). */
    interface Card {
        byte[] send(byte[] apdu) throws IOException;
    }

    /** What was read: number digits, expiry "MM/YY", the name if any. */
    static final class Result {
        final String num, exp, name;

        Result(String num, String exp, String name) {
            this.num = num;
            this.exp = exp;
            this.name = name;
        }
    }

    private static final byte[] PPSE = "2PAY.SYS.DDF01".getBytes();
    private static final int MAX_APPS = 4, MAX_RECORDS = 24;

    private Emv() {
    }

    /** Reads the card; null when it holds no readable number. */
    static Result read(Card card) throws IOException {
        List<byte[]> aids = new ArrayList<>();
        byte[] dir = ok(card.send(select(PPSE)));
        if (dir != null) {
            for (byte[] t : findAll(dir, 0x4F)) if (aids.size() < MAX_APPS) aids.add(t);
        }
        if (aids.isEmpty()) {
            // no directory: the common applications one by one
            for (String a : new String[]{"A0000000031010", "A0000000041010", "A0000000032010", "A0000000043060",
                    "A00000002501", "A0000001523010", "A0000000651010"}) aids.add(hex(a));
        }
        String num = null, exp = null, name = null;
        for (byte[] aid : aids) {
            byte[] fci = ok(card.send(select(aid)));
            if (fci == null) continue;
            byte[] pdol = find(fci, 0x9F38);
            byte[] gpo = ok(card.send(gpo(pdol)));
            List<byte[]> seen = new ArrayList<>();
            if (gpo != null) seen.add(gpo);
            byte[] afl = gpo == null ? null : afl(gpo);
            int reads = 0;
            for (int i = 0; afl != null && i + 3 < afl.length && reads < MAX_RECORDS; i += 4) {
                int sfi = (afl[i] & 0xFF) >> 3, first = afl[i + 1] & 0xFF, last = afl[i + 2] & 0xFF;
                for (int r = first; r <= last && r > 0 && reads < MAX_RECORDS; r++, reads++) {
                    byte[] rec = ok(card.send(new byte[]{0x00, (byte) 0xB2, (byte) r, (byte) ((sfi << 3) | 4), 0x00}));
                    if (rec != null) seen.add(rec);
                }
            }
            if (afl == null) {
                // no file list: the usual first records
                for (int sfi = 1; sfi <= 3; sfi++) for (int r = 1; r <= 3; r++) {
                    byte[] rec = ok(card.send(new byte[]{0x00, (byte) 0xB2, (byte) r, (byte) ((sfi << 3) | 4), 0x00}));
                    if (rec != null) seen.add(rec);
                }
            }
            for (byte[] d : seen) {
                if (num == null) num = pan(find(d, 0x5A));
                if (exp == null) exp = expiry(find(d, 0x5F24));
                if (name == null) name = holder(find(d, 0x5F20));
                for (int tag : new int[]{0x57, 0x9F6B}) {
                    String[] t2 = track2(find(d, tag));
                    if (t2 == null) continue;
                    if (num == null) num = t2[0];
                    if (exp == null) exp = t2[1];
                }
            }
            if (num != null) break;
        }
        return num == null ? null : new Result(num, exp, name);
    }

    // ---- commands ----
    static byte[] select(byte[] name) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        o.write(0x00); o.write(0xA4); o.write(0x04); o.write(0x00);
        o.write(name.length); o.write(name, 0, name.length); o.write(0x00);
        return o.toByteArray();
    }

    /** GET PROCESSING OPTIONS with the data object list the card asked for. */
    static byte[] gpo(byte[] pdol) {
        byte[] data = pdolData(pdol);
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        o.write(0x80); o.write(0xA8); o.write(0x00); o.write(0x00);
        o.write(data.length + 2); o.write(0x83); o.write(data.length); o.write(data, 0, data.length); o.write(0x00);
        return o.toByteArray();
    }

    static byte[] pdolData(byte[] pdol) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        int i = 0;
        while (pdol != null && i < pdol.length) {
            int tag = pdol[i++] & 0xFF;
            if ((tag & 0x1F) == 0x1F) {
                while (i < pdol.length) {
                    int b = pdol[i++] & 0xFF;
                    tag = (tag << 8) | b;
                    if ((b & 0x80) == 0 || tag > 0xFFFFFF) break;
                }
            }
            if (i >= pdol.length) break;
            int len = pdol[i++] & 0xFF;
            byte[] v = new byte[len];
            byte[] d = terminal(tag);
            if (d != null) System.arraycopy(d, 0, v, 0, Math.min(len, d.length));
            o.write(v, 0, len);
        }
        return o.toByteArray();
    }

    /** Neutral terminal values: no amount, today, a random number. */
    private static byte[] terminal(int tag) {
        switch (tag) {
            case 0x9F66: return new byte[]{0x36, 0x00, 0x40, 0x00};          // TTQ: contactless, online capable, no CVM
            case 0x9F1A: case 0x5F2A: return new byte[]{0x03, 0x00};          // Greece / not used for an amount
            case 0x9F35: return new byte[]{0x22};                             // terminal type: attended, offline capable
            case 0x9C: return new byte[]{0x00};
            case 0x9A: {
                Calendar c = Calendar.getInstance();
                return new byte[]{bcd(c.get(Calendar.YEAR) % 100), bcd(c.get(Calendar.MONTH) + 1), bcd(c.get(Calendar.DAY_OF_MONTH))};
            }
            case 0x9F37: {
                byte[] r = new byte[4];
                new SecureRandom().nextBytes(r);
                return r;
            }
            default: return null;                                             // zeros (amount 9F02 included)
        }
    }

    private static byte bcd(int n) {
        return (byte) (((n / 10) << 4) | (n % 10));
    }

    // ---- answers ----
    /** The data of an answer that ends in 90 00, else null. */
    static byte[] ok(byte[] r) {
        if (r == null || r.length < 2 || (r[r.length - 2] & 0xFF) != 0x90 || r[r.length - 1] != 0) return null;
        byte[] d = new byte[r.length - 2];
        System.arraycopy(r, 0, d, 0, d.length);
        return d;
    }

    /** The application file locator of a GPO answer (format 1 or 2). */
    static byte[] afl(byte[] gpo) {
        if (gpo.length > 2 && (gpo[0] & 0xFF) == 0x80) {
            int[] h = header(gpo, 0);
            if (h == null || h[2] < 2) return null;
            byte[] a = new byte[h[2] - 2];
            System.arraycopy(gpo, h[1] + 2, a, 0, a.length);
            return a;
        }
        return find(gpo, 0x94);
    }

    /** The first value of tag anywhere in BER-TLV data (nested). */
    static byte[] find(byte[] d, int tag) {
        List<byte[]> all = findAll(d, tag);
        return all.isEmpty() ? null : all.get(0);
    }

    static List<byte[]> findAll(byte[] d, int tag) {
        List<byte[]> out = new ArrayList<>();
        walk(d, 0, d == null ? 0 : d.length, tag, out, 0);
        return out;
    }

    private static void walk(byte[] d, int from, int to, int tag, List<byte[]> out, int depth) {
        int i = from;
        while (d != null && i < to && depth < 8) {
            if ((d[i] & 0xFF) == 0x00 || (d[i] & 0xFF) == 0xFF) { i++; continue; }   // padding
            int[] h = header(d, i);
            if (h == null || h[1] + h[2] > to) return;
            if (h[0] == tag) {
                byte[] v = new byte[h[2]];
                System.arraycopy(d, h[1], v, 0, h[2]);
                out.add(v);
            }
            if ((firstByte(h[0]) & 0x20) != 0) walk(d, h[1], h[1] + h[2], tag, out, depth + 1);   // constructed
            i = h[1] + h[2];
        }
    }

    private static int firstByte(int tag) {
        while (tag > 0xFF) tag >>= 8;
        return tag;
    }

    /** { tag, value start, value length } at i, or null. */
    static int[] header(byte[] d, int i) {
        if (i >= d.length) return null;
        int tag = d[i++] & 0xFF;
        if ((tag & 0x1F) == 0x1F) {
            do {
                if (i >= d.length) return null;
                tag = (tag << 8) | (d[i] & 0xFF);
            } while ((d[i++] & 0x80) != 0 && tag < 0xFFFFFF);
        }
        if (i >= d.length) return null;
        int len = d[i++] & 0xFF;
        if (len == 0x81) {
            if (i >= d.length) return null;
            len = d[i++] & 0xFF;
        } else if (len == 0x82) {
            if (i + 1 >= d.length) return null;
            len = ((d[i] & 0xFF) << 8) | (d[i + 1] & 0xFF);
            i += 2;
        } else if (len > 0x82) {
            return null;
        }
        return new int[]{tag, i, len};
    }

    /** Card number from 5A (BCD, F-padded): 12 to 19 digits. */
    static String pan(byte[] v) {
        if (v == null) return null;
        String s = bcdString(v).replace("F", "").replace("f", "");
        return s.matches("\\d{12,19}") ? s : null;
    }

    /** "MM/YY" from 5F24 (YYMMDD). */
    static String expiry(byte[] v) {
        if (v == null || v.length < 2) return null;
        String s = bcdString(v);
        return month(s.substring(2, 4), s.substring(0, 2));
    }

    /** Track 2 equivalent: { number, "MM/YY" } (number D YYMM …). */
    static String[] track2(byte[] v) {
        if (v == null) return null;
        String s = bcdString(v).toUpperCase();
        int d = s.indexOf('D');
        if (d < 12 || d > 19 || s.length() < d + 5) return null;
        String num = s.substring(0, d);
        if (!num.matches("\\d{12,19}")) return null;
        return new String[]{num, month(s.substring(d + 3, d + 5), s.substring(d + 1, d + 3))};
    }

    private static String month(String mm, String yy) {
        if (!mm.matches("\\d\\d") || !yy.matches("\\d\\d")) return null;
        int m = Integer.parseInt(mm);
        return m >= 1 && m <= 12 ? mm + "/" + yy : null;
    }

    /** 5F20, the holder's name, when it is a name (cards often carry "/" or blanks). */
    static String holder(byte[] v) {
        if (v == null) return null;
        String s = new String(v, java.nio.charset.StandardCharsets.ISO_8859_1).trim();
        if (s.indexOf('/') >= 0) {
            String[] p = s.split("/", 2);
            s = (p.length > 1 ? p[1].trim() + " " : "") + p[0].trim();
        }
        s = s.replaceAll("\\s+", " ").trim();
        return s.matches("[A-Za-z][A-Za-z .'-]{1,44}") ? s : null;
    }

    private static String bcdString(byte[] v) {
        StringBuilder b = new StringBuilder();
        for (byte x : v) b.append(String.format("%02X", x & 0xFF));
        return b.toString();
    }

    static byte[] hex(String s) {
        byte[] o = new byte[s.length() / 2];
        for (int i = 0; i < o.length; i++) o[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16);
        return o;
    }
}
