package com.nova.afk;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.os.*;

public class KeepAliveService extends Service {
    private PowerManager.WakeLock lock;

    private static Notification build(Context c, String text) {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            c.getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("afk", "AFK", NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(c, "afk");
        } else b = new Notification.Builder(c);
        return b.setContentTitle("NOVA AFK")
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setSmallIcon(android.R.drawable.stat_notify_sync).build();
    }

    static void update(Context c, String text) {
        c.getSystemService(NotificationManager.class).notify(1, build(c, text));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        startForeground(1, build(this, "NOVA AFK çalışıyor"));
        lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nova:afk");
        lock.acquire();
    }

    @Override public void onDestroy() { if (lock.isHeld()) lock.release(); super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
}
