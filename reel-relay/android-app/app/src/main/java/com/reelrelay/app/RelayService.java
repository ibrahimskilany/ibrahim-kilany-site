package com.reelrelay.app;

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
import android.util.Log;

import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;

/**
 * Keeps ReelRelay running in the background: a foreground service (with its notification)
 * that runs the Python engine and the dashboard on http://127.0.0.1:8765.
 */
public class RelayService extends Service {
    static final String ACTION_STOP = "com.reelrelay.app.STOP";
    private static final String CHANNEL = "running";
    private static final String TAG = "ReelRelay";
    private static volatile boolean pythonStarted = false;
    private PowerManager.WakeLock wakeLock;

    public static void start(Context context) {
        Intent i = new Intent(context, RelayService.class);
        context.startForegroundService(i);
    }

    @android.annotation.SuppressLint("WakelockTimeout")  // held for as long as the service runs
    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "ReelRelay running",
                NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Shown while ReelRelay watches your Telegram groups");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);

        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, RelayService.class).setAction(ACTION_STOP),
                PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_launcher_foreground)
                .setContentTitle("ReelRelay is running")
                .setContentText("Watching your Telegram groups for new videos")
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Stop", stop).build())
                .build();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(1, n);
        }

        // Keep the CPU awake enough to download and upload while the screen is off.
        PowerManager pm = getSystemService(PowerManager.class);
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ReelRelay::engine");
        wakeLock.setReferenceCounted(false);
        wakeLock.acquire();

        startPython();
    }

    private synchronized void startPython() {
        if (pythonStarted) return;
        pythonStarted = true;
        final String dir = getFilesDir().getAbsolutePath();
        Thread t = new Thread(() -> {
            try {
                if (!Python.isStarted()) Python.start(new AndroidPlatform(getApplicationContext()));
                Python.getInstance().getModule("reelrelay.android").callAttr("start", dir);
            } catch (Throwable e) {
                Log.e(TAG, "ReelRelay engine stopped", e);
            } finally {
                pythonStarted = false;
            }
        }, "reelrelay-engine");
        t.setDaemon(true);
        t.start();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            // Python can't be stopped cleanly from Java: end the whole app process.
            android.os.Process.killProcess(android.os.Process.myPid());
            return START_NOT_STICKY;
        }
        startPython();  // restarts the engine if it ever stopped
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
