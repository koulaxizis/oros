package gr.koulaxizis.apps;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * Apps that another app took over (orOS AUDIO-1 K6, Chris 2026-12-05:
 * Radio and Podcasts are tabs of orOS Music, one APK). Such an app is
 * never installed or updated by the manager any more; installed, it shows
 * "Replaced by …" with Remove (Android's own uninstall question), and the
 * app that replaces it is offered as usual. Pure.
 */
final class Replaced {
    private static final Map<String, String> BY;
    static {
        Map<String, String> m = new HashMap<>();
        m.put("online.useoros.radio", "online.useoros.music");
        m.put("online.useoros.podcasts", "online.useoros.music");
        BY = Collections.unmodifiableMap(m);
    }

    private Replaced() {}

    /** The package that replaces pkg, or null. */
    static String by(String pkg) {
        return pkg == null ? null : BY.get(pkg);
    }

    static boolean is(String pkg) {
        return by(pkg) != null;
    }
}
