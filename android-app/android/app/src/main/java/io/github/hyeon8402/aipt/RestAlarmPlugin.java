package io.github.hyeon8402.aipt;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

/**
 * The end of a rest, rung by Android itself: an exact alarm, so it also comes when the app was put
 * to sleep in the background (RestAlarmReceiver). There is one alarm; a new one replaces it.
 *   schedule { inMs, level 0..1, vibrate, title, text }  → { exact, notify, volume }
 *   cancel                                               also takes away the notification
 *   test { level, vibrate }                              rings now → { volume }
 * Asking for the notification: checkPermissions / requestPermissions, "notifications".
 * The web side is restAlarm in web/js/native.js.
 */
@CapacitorPlugin(
    name = "RestAlarm",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class RestAlarmPlugin extends Plugin {

    private static final long LONGEST = 60 * 60 * 1000L;

    static PendingIntent pending(Context c, Intent extras) {
        Intent i = new Intent(c, RestAlarmReceiver.class);
        if (extras != null) i.putExtras(extras);
        return PendingIntent.getBroadcast(c, 1802, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static float level(PluginCall call) {
        Double v = call.getDouble("level", 1.0);
        return v == null ? 1f : (float) Math.max(0, Math.min(1, v));
    }

    /** The phone's alarm volume, 0..1: at 0 nothing can be heard. */
    private double volume() {
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        int max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM);
        return max == 0 ? 0 : (double) am.getStreamVolume(AudioManager.STREAM_ALARM) / max;
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        Double inMs = call.getDouble("inMs");
        if (inMs == null || !(inMs > 0) || inMs > LONGEST) {
            call.reject("알람 시간이 맞지 않아요", "BAD_TIME");
            return;
        }
        Context c = getContext();
        RestAlarmReceiver.clear(c);
        Intent extras = new Intent();
        extras.putExtra("level", level(call));
        extras.putExtra("vibrate", Boolean.TRUE.equals(call.getBoolean("vibrate", true)));
        extras.putExtra("title", call.getString("title", "휴식 끝"));
        extras.putExtra("text", call.getString("text", ""));
        PendingIntent p = pending(c, extras);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long at = SystemClock.elapsedRealtime() + inMs.longValue();
        boolean exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
        try {
            if (exact) am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, p);
            else am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, p);
        } catch (SecurityException e) {
            call.reject("정확한 알람을 쓸 수 없어요", "NOT_ALLOWED");
            return;
        }
        Log.i("RestAlarm", "set, in " + inMs.longValue() + " ms, exact: " + exact);
        JSObject r = new JSObject();
        r.put("exact", exact);
        r.put("notify", ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).areNotificationsEnabled());
        r.put("volume", volume());
        call.resolve(r);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        Context c = getContext();
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(pending(c, null));
        RestAlarmReceiver.clear(c);
        RestAlarmSound.stop();
        Log.i("RestAlarm", "cancelled");
        call.resolve();
    }

    @PluginMethod
    public void test(PluginCall call) {
        RestAlarmSound.ring(getContext(), level(call), Boolean.TRUE.equals(call.getBoolean("vibrate", true)), null);
        JSObject r = new JSObject();
        r.put("volume", volume());
        call.resolve(r);
    }

    /** Back in the app: its own screen shows that the rest is over. */
    @Override
    protected void handleOnResume() {
        RestAlarmReceiver.inFront = true;
        RestAlarmReceiver.clear(getContext());
    }

    @Override
    protected void handleOnPause() {
        RestAlarmReceiver.inFront = false;
    }
}
