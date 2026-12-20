package com.studyyaar.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.SharedPreferences;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {

    private static final int REQ_OVERLAY = 4011;
    private static final int REQ_NOTIF = 4012;

    private WebView webView;
    private boolean pendingOverlay = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);

        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
            }
        }

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFFFFBF3);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if (Build.VERSION.SDK_INT >= 26) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setSupportZoom(false);
        s.setSaveFormData(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) s.setOffscreenPreRaster(true);

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new NativeBridge(), "StudyYaarNative");

        TimerBridgeBus.onCommand = cmd -> runOnUiThread(() -> {
            if (webView == null) return;
            String safe = cmd.replaceAll("[^a-zA-Z0-9_]", "");
            webView.evaluateJavascript("window.LD && LD.PiP && LD.PiP.nativeCmd && LD.PiP.nativeCmd('" + safe + "')", null);
        });

        TimerBridgeBus.onMonitorEvent = json -> runOnUiThread(() -> {
            if (webView == null) return;
            webView.evaluateJavascript("window.LD && LD.PiP && LD.PiP.onNativeSite && LD.PiP.onNativeSite(" + json + ")", null);
        });

        TimerBridgeBus.onScheduleTrigger = slotId -> runOnUiThread(() -> {
            if (webView == null || slotId == null) return;
            String safe = slotId.replaceAll("[^a-zA-Z0-9_-]", "");
            webView.evaluateJavascript("window.LD && LD.Scheduler && LD.Scheduler.triggerById && LD.Scheduler.triggerById('" + safe + "')", null);
        });

        String html = readAsset("study-yaar.html");
        webView.loadDataWithBaseURL("https://study-yaar.app/", html, "text/html", "UTF-8", null);
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (webView != null) {
            webView.evaluateJavascript("window.__syBg=false;window.LD&&LD.PiP&&LD.PiP.onNativeResume&&LD.PiP.onNativeResume();", null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        if (pendingOverlay && Settings.canDrawOverlays(this)) {
            pendingOverlay = false;
            startOverlayService();
            promptUsageAccessIfNeeded();
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (webView != null) {
            webView.evaluateJavascript("window.__syBg=true;", null);
        }
    }

    private String readAsset(String name) {
        try (InputStream is = getAssets().open(name);
             ByteArrayOutputStream bos = new ByteArrayOutputStream(1048576)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "<html><body><h2>Could not load Study Yaar</h2></body></html>";
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.hasExtra("triggerSlotId") && webView != null) {
            String safe = String.valueOf(intent.getStringExtra("triggerSlotId")).replaceAll("[^a-zA-Z0-9_-]", "");
            webView.evaluateJavascript("window.LD && LD.Scheduler && LD.Scheduler.triggerById && LD.Scheduler.triggerById('" + safe + "')", null);
        }
    }

    private void startOverlayServiceWithSchedule(String task, int durationMin, String msg) {
        Intent i = new Intent(this, FloatingTimerService.class);
        i.setAction(FloatingTimerService.ACTION_SHOW);
        if (task != null) i.putExtra(FloatingTimerService.EXTRA_SCHEDULE_TASK, task);
        if (durationMin > 0) i.putExtra(FloatingTimerService.EXTRA_SCHEDULE_DURATION, durationMin);
        if (msg != null) i.putExtra(FloatingTimerService.EXTRA_SCHEDULE_MSG, msg);
        startForegroundService(i);
    }

    private void startOverlayService() {
        Intent i = new Intent(this, FloatingTimerService.class);
        i.setAction(FloatingTimerService.ACTION_SHOW);
        startForegroundService(i);
    }

    private void stopOverlayService() {
        Intent i = new Intent(this, FloatingTimerService.class);
        i.setAction(FloatingTimerService.ACTION_HIDE);
        startService(i);
    }

    private void promptUsageAccessIfNeeded() {
        if (FocusAppMonitor.hasUsagePermission(this) || isFinishing()) return;
        new AlertDialog.Builder(this)
            .setTitle("Enable App Detection?")
            .setMessage("Allow 'Usage Access' for Study Yaar so your floating companion reacts when you switch to distracting apps (games, social media, chat, or entertainment).")
            .setPositiveButton("Allow Usage Access", (d, w) -> {
                Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            })
            .setNegativeButton("Later", null)
            .show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_OVERLAY) {
            if (Settings.canDrawOverlays(this)) {
                if (pendingOverlay) {
                    pendingOverlay = false;
                    startOverlayService();
                    promptUsageAccessIfNeeded();
                }
            } else {
                pendingOverlay = false;
                Toast.makeText(this, "Enable 'Display over other apps' for the floating Study Yaar widget.", Toast.LENGTH_LONG).show();
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    public final class NativeBridge {
        @JavascriptInterface
        public boolean isNativeApp() { return true; }

        @JavascriptInterface
        public boolean isOverlayActive() { return FloatingTimerService.isRunning; }

        @JavascriptInterface
        public boolean isAccessibilityEnabled() {
            return FocusAppMonitor.hasUsagePermission(MainActivity.this);
        }

        @JavascriptInterface
        public void openAccessibilitySettings() {
            runOnUiThread(() -> {
                Toast.makeText(
                    MainActivity.this,
                    "Allow 'Usage Access' for Study Yaar to detect distracting apps.",
                    Toast.LENGTH_LONG
                ).show();
                Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public void toggleOverlay() {
            runOnUiThread(() -> {
                if (FloatingTimerService.isRunning) {
                    stopOverlayService();
                } else if (!Settings.canDrawOverlays(MainActivity.this)) {
                    pendingOverlay = true;
                    Toast.makeText(MainActivity.this, "Allow 'Display over other apps' so Study Yaar can float immediately.", Toast.LENGTH_LONG).show();
                    Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()));
                    startActivityForResult(intent, REQ_OVERLAY);
                } else {
                    startOverlayService();
                    promptUsageAccessIfNeeded();
                }
            });
        }

        @JavascriptInterface
        public boolean savePngToGallery(String base64Png, String filename) {
            if (base64Png == null || base64Png.isEmpty()) return false;
            try {
                String cleanB64 = base64Png;
                int comma = cleanB64.indexOf(',');
                if (comma >= 0) cleanB64 = cleanB64.substring(comma + 1);
                byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) return false;

                String safeName = (filename != null ? filename : "study-yaar-card.png").replaceAll("[^a-zA-Z0-9._-]", "");
                if (!safeName.endsWith(".png")) safeName += ".png";

                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                    cv.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                    cv.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Study Yaar");
                    cv.put(MediaStore.Images.Media.IS_PENDING, 1);
                    Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return false;
                    try (OutputStream os = resolver.openOutputStream(uri)) {
                        if (os == null) return false;
                        os.write(bytes);
                        os.flush();
                    }
                    cv.clear();
                    cv.put(MediaStore.Images.Media.IS_PENDING, 0);
                    resolver.update(uri, cv, null, null);
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
                    if (dir != null && !dir.exists()) dir.mkdirs();
                    File out = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                }
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Saved to Gallery (Pictures/Study Yaar)!", Toast.LENGTH_SHORT).show());
                return true;
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Could not save card image.", Toast.LENGTH_SHORT).show());
                return false;
            }
        }

        @JavascriptInterface
        public String getTodayUsageStats() {
            return FocusAppMonitor.queryTodayUsageJson(MainActivity.this);
        }

        @JavascriptInterface
        public void syncOverlay(String json) {
            TimerBridgeBus.publishOverlayJson(json);
        }

        @JavascriptInterface
        public void syncScheduledAlarms(String slotsJson) {
            try {
                AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
                if (am == null) return;
                SharedPreferences sp = getSharedPreferences("sy_sched_alarms", MODE_PRIVATE);
                int prevCount = sp.getInt("count", 0);
                for (int idx = 0; idx < prevCount; idx++) {
                    Intent cancelInt = new Intent(MainActivity.this, ScheduleAlarmReceiver.class);
                    cancelInt.setAction(ScheduleAlarmReceiver.ACTION_SCHEDULE_ALARM);
                    PendingIntent cpi = PendingIntent.getBroadcast(
                        MainActivity.this, 7000 + idx, cancelInt,
                        PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
                    );
                    if (cpi != null) { am.cancel(cpi); cpi.cancel(); }
                }

                JSONArray arr = new JSONArray(slotsJson != null ? slotsJson : "[]");
                long now = System.currentTimeMillis();
                java.util.List<Object[]> upcoming = new java.util.ArrayList<>();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o == null || o.optBoolean("done", false) || o.optBoolean("triggered", false)) continue;
                    String dateStr = o.optString("date", "");
                    String timeStr = o.optString("time", "");
                    String[] dp = dateStr.split("-");
                    String[] tp = timeStr.split(":");
                    if (dp.length != 3 || tp.length < 2) continue;
                    Calendar cal = Calendar.getInstance();
                    cal.set(Calendar.YEAR, Integer.parseInt(dp[0]));
                    cal.set(Calendar.MONTH, Integer.parseInt(dp[1]) - 1);
                    cal.set(Calendar.DAY_OF_MONTH, Integer.parseInt(dp[2]));
                    cal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(tp[0]));
                    cal.set(Calendar.MINUTE, Integer.parseInt(tp[1]));
                    cal.set(Calendar.SECOND, 0);
                    cal.set(Calendar.MILLISECOND, 0);
                    long plannedStartMs = cal.getTimeInMillis();
                    int dur = Math.max(1, o.optInt("duration", 45));
                    long endMs = plannedStartMs + dur * 60000L;
                    if (endMs <= now + 15000L) continue;
                    long triggerAt = plannedStartMs < now + 1000L ? (now + 1000L) : plannedStartMs;
                    upcoming.add(new Object[]{ triggerAt, plannedStartMs, o.optString("id", "sc_" + i), o.optString("title", "Study Session"), dur });
                }
                java.util.Collections.sort(upcoming, (a, b) -> Long.compare((Long) a[0], (Long) b[0]));

                int scheduled = 0;
                for (int i = 0; i < upcoming.size() && scheduled < 40; i++) {
                    Object[] row = upcoming.get(i);
                    long triggerAt = (Long) row[0];
                    long plannedStartMs = (Long) row[1];
                    String slotId = (String) row[2];
                    String task = (String) row[3];
                    int dur = (Integer) row[4];

                    Intent ai = new Intent(MainActivity.this, ScheduleAlarmReceiver.class);
                    ai.setAction(ScheduleAlarmReceiver.ACTION_SCHEDULE_ALARM);
                    ai.putExtra("slotId", slotId);
                    ai.putExtra("task", task);
                    ai.putExtra("durationMin", dur);
                    ai.putExtra("plannedStartMs", plannedStartMs);
                    ai.putExtra("message", "\u23F0 Time for: " + task + "! (" + dur + "m Focus started)");

                    PendingIntent pi = PendingIntent.getBroadcast(
                        MainActivity.this, 7000 + scheduled, ai,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    );
                    try {
                        Intent showInt = new Intent(MainActivity.this, MainActivity.class);
                        showInt.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                        PendingIntent showPi = PendingIntent.getActivity(
                            MainActivity.this, 8000 + scheduled, showInt,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                        );
                        am.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerAt, showPi), pi);
                    } catch (Exception e1) {
                        try {
                            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                        } catch (Exception e2) {
                            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                        }
                    }
                    scheduled++;
                }
                sp.edit().putInt("count", scheduled).apply();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            if (Build.VERSION.SDK_INT >= 33) {
                runOnUiThread(() -> {
                    if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
                    }
                });
            }
        }

        @JavascriptInterface
        public void onScheduleTrigger(String payloadJson) {
            runOnUiThread(() -> {
                String slotId = "sched";
                String task = "Study Session";
                int dur = 45;
                String companion = "Sakhi";
                String msg = "\u23F0 Scheduled Focus Started!";
                try {
                    JSONObject o = new JSONObject(payloadJson != null ? payloadJson : "{}");
                    slotId = o.optString("id", slotId);
                    task = o.optString("task", task);
                    dur = o.optInt("durationMin", dur);
                    companion = o.optString("companion", companion);
                    msg = o.optString("message", msg);
                } catch (Exception ignored) {}

                // 1. Always post native Android heads-up notification
                ScheduleAlarmReceiver.postScheduleNotification(MainActivity.this, slotId, task, dur, companion, msg);

                // 2. Spawn native floating mini-timer overlay over all apps if permitted; else guide user once
                if (Settings.canDrawOverlays(MainActivity.this)) {
                    startOverlayServiceWithSchedule(task, dur, msg);
                } else {
                    pendingOverlay = true;
                    Toast.makeText(
                        MainActivity.this,
                        "Allow 'Display over other apps' so the floating mini-timer spawns over every app!",
                        Toast.LENGTH_LONG
                    ).show();
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()));
                        startActivityForResult(intent, REQ_OVERLAY);
                    } catch (Exception ignored) {}
                }
            });
        }
    }
}
