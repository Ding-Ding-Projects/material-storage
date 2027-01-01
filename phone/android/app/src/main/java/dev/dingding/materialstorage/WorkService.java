package dev.dingding.materialstorage;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Lets files go on being added, locked, sent and fetched while another app is open or the screen is off. Android asks
 * for a notification that says so, with how far it is and a way to pause it. Since Android 15 such work may run for six
 * hours a day; after that it goes on when the app is open again.
 */
public class WorkService extends Service {

    static final String CHANNEL = "work";
    static final String PAUSE = "dev.dingding.materialstorage.PAUSE";
    private static final int ID = 7;
    private PowerManager.WakeLock awake;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && PAUSE.equals(intent.getAction())) WorkPlugin.pause();
        WorkPlugin.Standing now = WorkPlugin.now;
        // Android wants the notification even when the work was over before this began.
        try {
            ServiceCompat.startForeground(this, ID, notice(this, now), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0);
        } catch (RuntimeException e) { // the time of today is used up, or the app is not on the screen any more
            WorkPlugin.cut();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (now == null || !now.going()) { end(); return START_NOT_STICKY; }
        if (awake == null) {
            awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "materialstorage:work");
            awake.setReferenceCounted(false);
        }
        awake.acquire(10 * 60_000L); // each new number asks for it again, so it never stays on by mistake
        return START_NOT_STICKY;
    }

    private void end() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onTimeout(int startId, int type) {
        WorkPlugin.cut();
        end();
    }

    @Override
    public void onDestroy() {
        if (awake != null && awake.isHeld()) awake.release();
        super.onDestroy();
    }

    private static Notification notice(Context c, WorkPlugin.Standing s) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.work_channel), NotificationManager.IMPORTANCE_LOW);
        m.createNotificationChannel(ch);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_mark).setContentTitle(s == null ? c.getString(R.string.app_name) : s.title)
            .setContentText(s == null ? "" : s.line).setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        if (s != null) {
            b.setProgress(1000, (int) Math.round(s.share * 1000), s.share <= 0);
            b.addAction(0, s.pause, PendingIntent.getService(c, 1, new Intent(c, WorkService.class).setAction(PAUSE), PendingIntent.FLAG_IMMUTABLE));
        }
        return b.build();
    }

    static void show(Context c) {
        c.getSystemService(NotificationManager.class).notify(ID, notice(c, WorkPlugin.now));
    }
}
