package com.studyyaar.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class FloatingTimerService extends Service {

    public static final String ACTION_SHOW = "com.studyyaar.app.SHOW_OVERLAY";
    public static final String ACTION_HIDE = "com.studyyaar.app.HIDE_OVERLAY";
    public static final String EXTRA_SCHEDULE_TASK = "extra_schedule_task";
    public static final String EXTRA_SCHEDULE_DURATION = "extra_schedule_duration";
    public static final String EXTRA_SCHEDULE_MSG = "extra_schedule_msg";
    public static final String EXTRA_SCHEDULE_START_MS = "extra_schedule_start_ms";
    private static final String CHANNEL_ID = "study_yaar_floating_timer";
    private static final int NOTIF_ID = 1081;

    private static final float STAGE_W_DP = 336f;
    private static final float STAGE_H_DP = 228f;
    private static final float MIN_SCALE = 0.56f;
    private static final float MAX_SCALE = 1.35f;

    public static volatile boolean isRunning = false;

    private WindowManager wm;
    private WebView overlayWeb;
    private WindowManager.LayoutParams params;
    private SharedPreferences prefs;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private HandlerThread pollThread;
    private Handler pollHandler;
    private boolean pageReady = false;
    private String lastPushed = "";
    private float curScale = 0.92f;
    private long lastScaleFrameMs = 0L;
    private long lastDragFrameMs = 0L;
    private int lastSavedStateLen = 0;

    // Background-thread Usage Access foreground app poller (ZERO main UI thread stalls!)
    private final Runnable usagePoller = new Runnable() {
        @Override
        public void run() {
            if (!isRunning) return;
            FocusAppMonitor.pollForegroundApp(FloatingTimerService.this);
            Handler ph = pollHandler;
            if (ph != null) ph.postDelayed(this, 1200L);
        }
    };

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        prefs = getSharedPreferences("sy_overlay_prefs", MODE_PRIVATE);
        curScale = clampScale(prefs.getFloat("scale", 0.92f));
        pollThread = new HandlerThread("UsagePollWorker", android.os.Process.THREAD_PRIORITY_BACKGROUND);
        pollThread.start();
        pollHandler = new Handler(pollThread.getLooper());
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_HIDE.equals(intent.getAction())) {
            removeOverlay();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification notif = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, notif);
        }

        isRunning = true;
        TimerBridgeBus.onOverlayState = json -> mainHandler.post(() -> pushToWeb(json));
        TimerBridgeBus.onOverlayMonitor = json -> mainHandler.post(() -> pushDirectMonitor(json));

        if (overlayWeb == null) {
            showOverlay();
        } else {
            overlayWeb.setVisibility(View.VISIBLE);
            TimerBridgeBus.sendCommand("overlay_ready");
        }

        if (pollHandler != null) { pollHandler.removeCallbacks(usagePoller); pollHandler.postDelayed(usagePoller, 1000L); }
        if (intent != null && intent.hasExtra(EXTRA_SCHEDULE_MSG)) {
            String schedMsg = intent.getStringExtra(EXTRA_SCHEDULE_MSG);
            int schedDur = intent.getIntExtra(EXTRA_SCHEDULE_DURATION, 45);
            long plannedStartMs = intent.getLongExtra(EXTRA_SCHEDULE_START_MS, 0L);
            try {
                String baseStr = TimerBridgeBus.lastOverlayJson;
                if (baseStr == null || baseStr.trim().length() < 2) {
                    baseStr = prefs != null ? prefs.getString("last_full_state", "{}") : "{}";
                }
                JSONObject obj = (baseStr != null && baseStr.trim().startsWith("{")) ? new JSONObject(baseStr) : new JSONObject();
                long now = System.currentTimeMillis();
                int totalSec = Math.max(60, schedDur * 60);
                int driftSec = (plannedStartMs > 0L && now > plannedStartMs + 5000L) ? (int) ((now - plannedStartMs) / 1000L) : 0;
                int remSec = Math.max(30, totalSec - Math.min(totalSec - 30, Math.max(0, driftSec)));
                obj.put("running", true);
                obj.put("status", "running");
                obj.put("mode", "focus");
                obj.put("planned", totalSec);
                obj.put("remSec", remSec);
                obj.put("endAt", now + remSec * 1000L);
                obj.put("bubbleText", schedMsg);
                obj.put("bubbleKind", "normal");
                obj.put("bubbleSeq", now);
                String merged = obj.toString();
                TimerBridgeBus.lastOverlayJson = merged;
                if (prefs != null) prefs.edit().putString("last_full_state", merged).apply();
            } catch (Exception ignored) {}
        }

        pushToWeb(TimerBridgeBus.lastOverlayJson);
        return START_STICKY;
    }

    private DisplayMetrics getMetrics() {
        return getResources().getDisplayMetrics();
    }

    private float getMaxScaleForScreen() {
        DisplayMetrics dm = getMetrics();
        float d = dm.density;
        float maxByWidth = (dm.widthPixels - 12f * d) / (STAGE_W_DP * d);
        float maxByHeight = (dm.heightPixels * 0.62f) / (STAGE_H_DP * d);
        return Math.max(MIN_SCALE + 0.10f, Math.min(MAX_SCALE, Math.min(maxByWidth, maxByHeight)));
    }

    private float clampScale(float s) {
        return Math.max(MIN_SCALE, Math.min(getMaxScaleForScreen(), s));
    }

    private void clampPositionToScreen() {
        if (params == null) return;
        DisplayMetrics dm = getMetrics();
        int pad = (int) (4 * dm.density);
        int maxX = Math.max(pad, dm.widthPixels - params.width - pad);
        int maxY = Math.max(pad, dm.heightPixels - params.height - pad);
        params.x = Math.max(pad, Math.min(maxX, params.x));
        params.y = Math.max(pad, Math.min(maxY, params.y));
    }

    private void saveLayoutPrefs() {
        if (prefs == null || params == null) return;
        DisplayMetrics dm = getMetrics();
        float xFrac = dm.widthPixels > 0 ? (params.x / (float) dm.widthPixels) : 0.04f;
        float yFrac = dm.heightPixels > 0 ? (params.y / (float) dm.heightPixels) : 0.16f;
        prefs.edit()
            .putFloat("scale", curScale)
            .putFloat("x_frac", xFrac)
            .putFloat("y_frac", yFrac)
            .apply();
    }

    private void applyScale(float newScale, boolean save, boolean showHud, boolean smooth, boolean anchorCenter) {
        float clamped = clampScale(newScale);
        if (overlayWeb != null && params != null) {
            float d = getMetrics().density;
            int oldW = params.width;
            int oldH = params.height;
            int newW = Math.round(STAGE_W_DP * d * clamped);
            int newH = Math.round(STAGE_H_DP * d * clamped);
            if (anchorCenter && oldW > 0 && oldH > 0) {
                params.x += (oldW - newW) / 2;
                params.y += (oldH - newH) / 2;
            }
            curScale = clamped;
            params.width = newW;
            params.height = newH;
            clampPositionToScreen();
            try { wm.updateViewLayout(overlayWeb, params); } catch (Exception ignored) {}
            if (pageReady) {
                overlayWeb.evaluateJavascript(
                    "window.__setOverlayScale && window.__setOverlayScale("
                        + curScale + "," + (showHud ? "true" : "false") + "," + (smooth ? "true" : "false") + ");",
                    null
                );
            }
        } else {
            curScale = clamped;
        }
        if (save) saveLayoutPrefs();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (overlayWeb != null && params != null) {
            mainHandler.post(() -> applyScale(curScale, false, false, true, false));
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void showOverlay() {
        WebView wv = new WebView(this);
        overlayWeb = wv;
        wv.setBackgroundColor(Color.TRANSPARENT);
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        if (Build.VERSION.SDK_INT >= 26) {
            wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        wv.setHorizontalScrollBarEnabled(false);
        wv.setVerticalScrollBarEnabled(false);
        wv.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setDomStorageEnabled(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setSupportZoom(false);
        s.setSaveFormData(false);

        wv.addJavascriptInterface(new OverlayBridge(), "OverlayBridge");
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                lastPushed = "";
                applyScale(curScale, false, false, false, false);
                // Restore cached SVG map first so character appears even if MainActivity was swiped from Recents
                String savedState = prefs != null ? prefs.getString("last_full_state", "") : "";
                String trimmedState = savedState != null ? savedState.trim() : "";
                if (trimmedState.length() > 10 && trimmedState.startsWith("{") && trimmedState.endsWith("}")) {
                    overlayWeb.evaluateJavascript("window.__applyOverlayState && window.__applyOverlayState(" + trimmedState + ");", null);
                }
                pushToWeb(TimerBridgeBus.lastOverlayJson);
                if (TimerBridgeBus.lastMonitorJson != null && !TimerBridgeBus.lastMonitorJson.isEmpty()) {
                    pushDirectMonitor(TimerBridgeBus.lastMonitorJson);
                }
                TimerBridgeBus.sendCommand("overlay_ready");
            }
        });

        DisplayMetrics dm = getMetrics();
        float d = dm.density;
        curScale = clampScale(curScale);
        params = new WindowManager.LayoutParams(
            Math.round(STAGE_W_DP * d * curScale),
            Math.round(STAGE_H_DP * d * curScale),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.START;
        float savedX = prefs.getFloat("x_frac", 0.04f);
        float savedY = prefs.getFloat("y_frac", 0.16f);
        params.x = Math.round(savedX * dm.widthPixels);
        params.y = Math.round(savedY * dm.heightPixels);
        clampPositionToScreen();

        final int slop = ViewConfiguration.get(this).getScaledTouchSlop();
        final int[] orig = new int[2];
        final float[] down = new float[2];
        final float[] startScale = new float[1];
        final boolean[] dragging = new boolean[1];
        final boolean[] cornerResizing = new boolean[1];

        final ScaleGestureDetector scaleDetector = new ScaleGestureDetector(this, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override
            public boolean onScale(ScaleGestureDetector detector) {
                long now = System.currentTimeMillis();
                if (now - lastScaleFrameMs < 24L) return true;
                lastScaleFrameMs = now;
                applyScale(curScale * detector.getScaleFactor(), false, true, false, true);
                return true;
            }
            @Override
            public void onScaleEnd(ScaleGestureDetector detector) {
                applyScale(curScale, true, true, false, false);
            }
        });

        wv.setOnTouchListener((v, ev) -> {
            scaleDetector.onTouchEvent(ev);
            if (scaleDetector.isInProgress() || ev.getPointerCount() > 1) {
                if (dragging[0]) {
                    dragging[0] = false;
                    setJsDragging(false);
                }
                cornerResizing[0] = false;
                return true;
            }
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    orig[0] = params.x;
                    orig[1] = params.y;
                    down[0] = ev.getRawX();
                    down[1] = ev.getRawY();
                    dragging[0] = false;
                    float gripZone = Math.max(36f * getMetrics().density, 32f * getMetrics().density * curScale);
                    boolean inCorner = (ev.getX() >= params.width - gripZone) && (ev.getY() >= params.height - gripZone);
                    cornerResizing[0] = inCorner;
                    startScale[0] = curScale;
                    return inCorner;
                case MotionEvent.ACTION_MOVE:
                    float dx = ev.getRawX() - down[0];
                    float dy = ev.getRawY() - down[1];
                    if (cornerResizing[0]) {
                        long now = System.currentTimeMillis();
                        if (now - lastScaleFrameMs < 24L) return true;
                        lastScaleFrameMs = now;
                        float dens = getMetrics().density;
                        float baseW = STAGE_W_DP * dens;
                        float baseH = STAGE_H_DP * dens;
                        float deltaScale = ((dx / baseW) * 0.65f) + ((dy / baseH) * 0.35f);
                        applyScale(startScale[0] + deltaScale, false, true, false, false);
                        return true;
                    }
                    if (!dragging[0] && Math.hypot(dx, dy) > slop) {
                        dragging[0] = true;
                        setJsDragging(true);
                        MotionEvent cancel = MotionEvent.obtain(ev);
                        cancel.setAction(MotionEvent.ACTION_CANCEL);
                        v.onTouchEvent(cancel);
                        cancel.recycle();
                    }
                    if (dragging[0]) {
                        long now = System.currentTimeMillis();
                        if (now - lastDragFrameMs < 16L) return true;
                        lastDragFrameMs = now;
                        int prevX = params.x;
                        int prevY = params.y;
                        params.x = orig[0] + (int) dx;
                        params.y = orig[1] + (int) dy;
                        clampPositionToScreen();
                        if (params.x != prevX || params.y != prevY) {
                            try { wm.updateViewLayout(wv, params); } catch (Exception ignored) {}
                        }
                        return true;
                    }
                    return false;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    if (cornerResizing[0]) {
                        cornerResizing[0] = false;
                        applyScale(curScale, true, true, false, false);
                        return true;
                    }
                    if (dragging[0]) {
                        dragging[0] = false;
                        setJsDragging(false);
                        saveLayoutPrefs();
                        return true;
                    }
                    return false;
                default:
                    return false;
            }
        });

        wv.loadDataWithBaseURL("https://study-yaar.app/", readAsset("overlay-widget.html"), "text/html", "UTF-8", null);
        wm.addView(wv, params);
    }

    private void setJsDragging(boolean isDrag) {
        if (pageReady && overlayWeb != null) {
            overlayWeb.evaluateJavascript(
                "window.__setOverlayDragging && window.__setOverlayDragging(" + (isDrag ? "true" : "false") + ");",
                null
            );
        }
    }

    private void pushDirectMonitor(String json) {
        if (!pageReady || overlayWeb == null || json == null) return;
        overlayWeb.evaluateJavascript("window.__onDirectMonitor && window.__onDirectMonitor(" + json + ");", null);
    }

    private void pushToWeb(String json) {
        if (json != null && json.contains("\"svgMap\"") && prefs != null && json.length() != lastSavedStateLen) {
            lastSavedStateLen = json.length();
            prefs.edit().putString("last_full_state", json).apply();
        }
        if (!pageReady || overlayWeb == null || json == null || json.equals(lastPushed)) return;
        lastPushed = json;
        overlayWeb.evaluateJavascript("window.__applyOverlayState && window.__applyOverlayState(" + json + ");", null);
    }

    public final class OverlayBridge {
        @JavascriptInterface
        public void onAction(String cmd) {
            mainHandler.post(() -> {
                if ("resize_cycle".equals(cmd)) {
                    float next;
                    if (curScale < 0.72f) next = 0.84f;
                    else if (curScale < 0.94f) next = 1.00f;
                    else if (curScale < 1.12f) next = Math.min(1.20f, getMaxScaleForScreen());
                    else next = 0.64f;
                    applyScale(next, true, true, true, true);
                } else if ("close".equals(cmd)) {
                    TimerBridgeBus.sendCommand("closed");
                    removeOverlay();
                    stopForeground(STOP_FOREGROUND_REMOVE);
                    stopSelf();
                } else if ("open_app".equals(cmd)) {
                    Intent open = new Intent(FloatingTimerService.this, MainActivity.class);
                    open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    startActivity(open);
                } else {
                    TimerBridgeBus.sendCommand(cmd);
                }
            });
        }
    }

    private void removeOverlay() {
        isRunning = false;
        if (pollHandler != null) pollHandler.removeCallbacks(usagePoller);
        pageReady = false;
        lastPushed = "";
        TimerBridgeBus.onOverlayState = null;
        TimerBridgeBus.onOverlayMonitor = null;
        if (overlayWeb != null) {
            try { wm.removeView(overlayWeb); } catch (Exception ignored) {}
            try { overlayWeb.destroy(); } catch (Exception ignored) {}
            overlayWeb = null;
        }
    }

    private void createChannel() {
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Study Yaar Floating Companion",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Keeps your transparent Study Yaar companion floating smoothly over other apps");
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.createNotificationChannel(ch);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Study Yaar Companion Active")
            .setContentText("Drag corner grip, pinch, or tap ⤢ to resize")
            .setOngoing(true)
            .setContentIntent(pi)
            .build();
    }

    private String readAsset(String name) {
        try (InputStream is = getAssets().open(name);
             ByteArrayOutputStream bos = new ByteArrayOutputStream(65536)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "<html><body></body></html>";
        }
    }

    @Override
    public void onDestroy() {
        removeOverlay();
        if (pollThread != null) {
            try { pollThread.quitSafely(); } catch (Exception ignored) {}
            pollThread = null;
            pollHandler = null;
        }
        super.onDestroy();
    }
}
