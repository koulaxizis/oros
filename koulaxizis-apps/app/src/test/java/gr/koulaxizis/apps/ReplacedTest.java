package gr.koulaxizis.apps;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.Test;

/** orOS AUDIO-1 K6: Radio and Podcasts are tabs of Music, one APK. */
public class ReplacedTest {
    private static AppInfo offer(String pkg, long code) {
        return new AppInfo("oros", pkg, pkg, null, "v" + code, code, false, "https://x/" + pkg + ".apk",
            "00", 1, Collections.singleton("aa"), null, null, null);
    }

    @Test
    public void radioAndPodcastsAreReplacedByMusic() {
        assertEquals("online.useoros.music", Replaced.by("online.useoros.radio"));
        assertEquals("online.useoros.music", Replaced.by("online.useoros.podcasts"));
        assertNull(Replaced.by("online.useoros.music"));
        assertNull(Replaced.by(null));
        assertFalse(Replaced.is("online.useoros.twa"));
        assertTrue(Replaced.is("online.useoros.radio"));
    }

    @Test
    public void aReplacedAppIsNeverAnUpdate() {
        Map<String, Installed> phone = new HashMap<>();
        phone.put("online.useoros.radio", new Installed(1, "v1", Collections.singleton("aa")));
        phone.put("online.useoros.music", new Installed(1, "v1", Collections.singleton("aa")));
        List<AppInfo> list = Updates.pending(Arrays.asList(offer("online.useoros.radio", 2), offer("online.useoros.music", 2)), phone::get);
        assertEquals(1, list.size());
        assertEquals("online.useoros.music", list.get(0).pkg);
    }
}
