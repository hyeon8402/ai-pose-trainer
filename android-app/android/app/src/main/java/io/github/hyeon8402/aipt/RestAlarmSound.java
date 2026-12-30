package io.github.hyeon8402.aipt;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;

/**
 * Three rising three-tone chirps (the same as beep() in web/js/log/rest.js), about two seconds,
 * on the phone's alarm volume. USAGE_ALARM matters: since Android 17 an app in the background may
 * only be heard like that, and only with the exact-alarm permission.
 */
final class RestAlarmSound {

    private static final int RATE = 44100;
    private static final double SECONDS = 2.1;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static AudioTrack playing;

    private RestAlarmSound() {}

    private static short[] chirps(float level) {
        short[] pcm = new short[(int) (RATE * SECONDS)];
        double drive = 0.6 + level * 1.4; // louder levels are also brighter
        double[] tones = { 880, 1175, 1568 };
        for (int r = 0; r < 3; r++) {
            for (int k = 0; k < 3; k++) {
                int start = (int) ((r * 0.7 + k * 0.16) * RATE);
                int count = (int) (0.14 * RATE);
                for (int i = 0; i < count && start + i < pcm.length; i++) {
                    double t = (double) i / RATE;
                    double fade = Math.min(1, Math.min(i / 220.0, (count - i) / 220.0));
                    double x = Math.sin(2 * Math.PI * tones[k] * t) + 0.3 * Math.sin(6 * Math.PI * tones[k] * t);
                    pcm[start + i] = (short) (Math.max(-1, Math.min(1, x * drive)) * level * fade * 32000);
                }
            }
        }
        return pcm;
    }

    /** `done` always runs, about two seconds later. */
    static synchronized void ring(Context c, float level, boolean vibrate, Runnable done) {
        stop();
        if (vibrate) {
            try {
                Vibrator v = (Vibrator) c.getSystemService(Context.VIBRATOR_SERVICE);
                VibrationEffect e = VibrationEffect.createWaveform(new long[] { 0, 400, 150, 400, 150, 400 }, -1);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    v.vibrate(e, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM));
                } else {
                    v.vibrate(e, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
                }
            } catch (Exception e) {
                Log.w("RestAlarm", "no vibration", e);
            }
        }
        if (level > 0) {
            try {
                short[] pcm = chirps(level);
                AudioTrack t = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .setBufferSizeInBytes(pcm.length * 2)
                    .build();
                t.write(pcm, 0, pcm.length);
                t.play();
                playing = t;
                MAIN.postDelayed(() -> Log.i("RestAlarm", "played " + head(t) + " of " + pcm.length), 1500);
            } catch (Exception e) {
                Log.w("RestAlarm", "no sound", e);
            }
        }
        final AudioTrack mine = playing;
        MAIN.postDelayed(() -> {
            synchronized (RestAlarmSound.class) {
                if (mine != null && playing == mine) stop();
            }
            if (done != null) done.run();
        }, (long) (SECONDS * 1000) + 300);
    }

    private static int head(AudioTrack t) {
        try {
            return t.getPlaybackHeadPosition();
        } catch (Exception e) {
            return -1;
        }
    }

    static synchronized void stop() {
        if (playing == null) return;
        try {
            playing.stop();
        } catch (Exception ignored) {}
        playing.release();
        playing = null;
    }
}
