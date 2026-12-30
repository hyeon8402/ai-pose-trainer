package io.github.hyeon8402.aipt;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import androidx.core.app.NotificationCompat;

/** The alarm of RestAlarmPlugin went off: sound, vibration and, outside the app, a notification. */
public class RestAlarmReceiver extends BroadcastReceiver {

    private static final String CHANNEL = "rest-end";
    private static final int ID = 1802;
    /** Is the app on the screen? Then its rest bar says it and no notification is needed. */
    static volatile boolean inFront = false;

    static void clear(Context c) {
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(ID);
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        Log.i("RestAlarm", "rang, app in front: " + inFront);
        if (!inFront) {
            try {
                show(c, intent.getStringExtra("title"), intent.getStringExtra("text"));
            } catch (Exception e) {
                Log.w("RestAlarm", "no notification", e);
            }
        }
        // the phone stays awake until finish(), so the sound is not cut off with the screen off
        PendingResult done = goAsync();
        RestAlarmSound.ring(c, intent.getFloatExtra("level", 1f), intent.getBooleanExtra("vibrate", true), done::finish);
    }

    private static void show(Context c, String title, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        // without a sound of its own: RestAlarmSound rings, as loud as set in the app
        NotificationChannel ch = new NotificationChannel(CHANNEL, "휴식 끝", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("세트 사이 휴식이 끝났을 때");
        ch.setSound(null, null);
        ch.enableVibration(false);
        nm.createNotificationChannel(ch);
        Intent open = new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Notification n = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_rest)
            .setContentTitle(title == null ? "휴식 끝" : title)
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setTimeoutAfter(10 * 60 * 1000L)
            .setContentIntent(PendingIntent.getActivity(c, ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .build();
        nm.notify(ID, n);
    }
}
