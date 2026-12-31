package online.useoros.twa;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;

/**
 * GATE-PHONE GP-2: keeps the hidden orOS going.
 *
 * At boot and after an app update it starts {@link GateHostService} again
 * when the switch is on (specialUse may start from BOOT_COMPLETED on
 * Android 15, dataSync may not). Every 15 minutes a quiet alarm checks
 * that the hidden orOS still asks (`seen`); 10 minutes without a word
 * and it starts the service again (a hung page is opened again). Where
 * Android refuses a start from the background (battery limits on, no
 * exact alarms), one notification "orOS Gate stopped" asks for a tap,
 * which Android always allows. Nothing runs while the switch is off.
 */
public class GateHostReceiver extends BroadcastReceiver {
    static final String ACT_CHECK = "online.useoros.twa.GATE_HOST_CHECK";
    static final long EVERY = 15 * 60_000L;
    static final long STALE = 10 * 60_000L;
    private static final String CH_WARN = "gate-host-warn";
    private static final int NOTE_WARN = 7302;

    @Override
    public void onReceive(Context c, Intent in) {
        if (!GateHost.can()) return;
        String a = in != null ? in.getAction() : null;
        boolean boot = Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a);
        if (!boot && !ACT_CHECK.equals(a)) return;
        if (!GateHost.state(c).optBoolean("on")) { disarm(c); return; }
        arm(c);
        if (!boot && !GateHost.stale(c, STALE)) { clearWarn(c); return; }
        try {
            Intent i = new Intent(c, GateHostService.class).setAction(GateHostService.ACT_START).putExtra("reload", !boot);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
            clearWarn(c);
        } catch (RuntimeException e) {   // ForegroundServiceStartNotAllowedException: ask for a tap
            warn(c);
        }
    }

    /** The next check in 15 minutes (exact where the app may, else inexact). */
    static void arm(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        PendingIntent pi = pending(c);
        long at = SystemClock.elapsedRealtime() + EVERY;
        try {
            if (Build.VERSION.SDK_INT >= 23 && Reminders.exact(c)) am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
            else if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
            else am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
        } catch (SecurityException e) {
            am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
        }
    }

    static void disarm(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.cancel(pending(c));
        clearWarn(c);
    }

    private static PendingIntent pending(Context c) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, GateHostReceiver.class).setAction(ACT_CHECK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** "orOS Gate stopped": a tap starts it again (a notification tap may start a foreground service). */
    static void warn(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH_WARN) == null) {
            nm.createNotificationChannel(new NotificationChannel(CH_WARN, c.getString(R.string.channel_gate_host_warn), NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent i = new Intent(c, GateHostService.class).setAction(GateHostService.ACT_START).putExtra("reload", true);
        int f = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent tap = Build.VERSION.SDK_INT >= 26 ? PendingIntent.getForegroundService(c, 3, i, f) : PendingIntent.getService(c, 3, i, f);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH_WARN) : new Notification.Builder(c);
        nm.notify(NOTE_WARN, b.setSmallIcon(R.drawable.ic_stat_oros)
                .setContentTitle(c.getString(R.string.gh_stopped))
                .setContentText(c.getString(R.string.gh_stopped_text))
                .setStyle(new Notification.BigTextStyle().bigText(c.getString(R.string.gh_stopped_text)))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build());
    }

    static void clearWarn(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(NOTE_WARN);
    }
}
