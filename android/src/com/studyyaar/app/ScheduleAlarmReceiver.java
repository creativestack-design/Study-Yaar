package com.studyyaar.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;

public class ScheduleAlarmReceiver extends BroadcastReceiver {

    public static final String ACTION_SCHEDULE_ALARM = "com.studyyaar.app.SCHEDULE_ALARM";
    public static final String CHANNEL_ID = "study_yaar_schedule_alerts";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String slotId = intent.getStringExtra("slotId");
        String task = intent.getStringExtra("task");
        int durationMin = intent.getIntExtra("durationMin", 45);
        long plannedStartMs = intent.getLongExtra("plannedStartMs", 0L);
        String companion = intent.getStringExtra("companion");
        String message = intent.getStringExtra("message");

        if (task == null || task.trim().isEmpty()) task = "Study Session";
        if (companion == null || companion.trim().isEmpty()) companion = "Sakhi";
        if (message == null || message.trim().isEmpty()) {
            message = "\u23F0 Time for: " + task + "! (" + durationMin + "m Focus started)";
        }

        // 1. Post high-priority heads-up Android notification
        postScheduleNotification(context, slotId, task, durationMin, companion, message);

        // 2. Spawn native floating mini-timer overlay with task chat bubble if permitted
        if (Settings.canDrawOverlays(context)) {
            try {
                Intent svc = new Intent(context, FloatingTimerService.class);
                svc.setAction(FloatingTimerService.ACTION_SHOW);
                svc.putExtra(FloatingTimerService.EXTRA_SCHEDULE_TASK, task);
                svc.putExtra(FloatingTimerService.EXTRA_SCHEDULE_DURATION, durationMin);
                svc.putExtra(FloatingTimerService.EXTRA_SCHEDULE_MSG, message);
                svc.putExtra(FloatingTimerService.EXTRA_SCHEDULE_START_MS, plannedStartMs);
                context.startForegroundService(svc);
            } catch (Exception ignored) {}
        }

        // 3. Notify WebView if MainActivity is alive so the main focus timer starts in sync
        if (slotId != null && !slotId.isEmpty()) {
            TimerBridgeBus.sendScheduleTrigger(slotId);
        }
    }

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Scheduled Study Sessions",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Alerts when your scheduled study slot starts");
            ch.enableVibration(true);
            ch.setShowBadge(true);
            nm.createNotificationChannel(ch);
        }
    }

    public static void postScheduleNotification(
        Context context,
        String slotId,
        String task,
        int durationMin,
        String companion,
        String message
    ) {
        try {
            ensureChannel(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (slotId != null) openIntent.putExtra("triggerSlotId", slotId);

            int reqCode = slotId != null ? Math.abs(slotId.hashCode()) : 2048;
            PendingIntent pi = PendingIntent.getActivity(
                context,
                reqCode,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            String title = "\u23F0 " + task + " (" + durationMin + "m Focus)";
            String body = (companion != null && !companion.isEmpty() ? companion + ": " : "") + message;

            Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);

            nb.setSmallIcon(R.mipmap.ic_launcher)
              .setContentTitle(title)
              .setContentText(body)
              .setStyle(new Notification.BigTextStyle().bigText(body))
              .setAutoCancel(true)
              .setContentIntent(pi)
              .setCategory(Notification.CATEGORY_REMINDER)
              .setVisibility(Notification.VISIBILITY_PUBLIC);

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                nb.setPriority(Notification.PRIORITY_HIGH);
                nb.setDefaults(Notification.DEFAULT_ALL);
            }

            nm.notify(3000 + (reqCode % 500), nb.build());
        } catch (Exception ignored) {}
    }
}
