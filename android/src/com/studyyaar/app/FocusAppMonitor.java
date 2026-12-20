package com.studyyaar.app;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Process;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public final class FocusAppMonitor {

    private static final class AppMeta {
        final String label;
        final String category;
        AppMeta(String label, String category) {
            this.label = label;
            this.category = category;
        }
    }

    private static final ConcurrentHashMap<String, AppMeta> META_CACHE = new ConcurrentHashMap<>();
    private static volatile String lastPkg = "";

    public static boolean hasUsagePermission(Context ctx) {
        try {
            AppOpsManager ops = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return false;
            int mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    private static AppMeta getMeta(Context ctx, String pkg) {
        AppMeta cached = META_CACHE.get(pkg);
        if (cached != null) return cached;
        String label = fallbackName(pkg);
        String cat = "undefined";
        try {
            PackageManager pm = ctx.getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            CharSequence l = pm.getApplicationLabel(ai);
            if (l != null && l.length() > 0) label = l.toString().trim();
            if (Build.VERSION.SDK_INT >= 26) {
                switch (ai.category) {
                    case ApplicationInfo.CATEGORY_GAME: cat = "game"; break;
                    case ApplicationInfo.CATEGORY_SOCIAL: cat = "social"; break;
                    case ApplicationInfo.CATEGORY_VIDEO: cat = "video"; break;
                    case ApplicationInfo.CATEGORY_AUDIO: cat = "audio"; break;
                    case ApplicationInfo.CATEGORY_PRODUCTIVITY: cat = "productivity"; break;
                    case ApplicationInfo.CATEGORY_NEWS: cat = "news"; break;
                    case ApplicationInfo.CATEGORY_MAPS: cat = "maps"; break;
                    default: cat = "undefined"; break;
                }
            }
            if ("undefined".equals(cat) && (ai.flags & ApplicationInfo.FLAG_IS_GAME) != 0) {
                cat = "game";
            }
        } catch (Exception ignored) {}
        AppMeta meta = new AppMeta(label, cat);
        META_CACHE.put(pkg, meta);
        return meta;
    }

    public static void pollForegroundApp(Context ctx) {
        if (!hasUsagePermission(ctx)) return;
        try {
            UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return;
            long end = System.currentTimeMillis();
            long start = end - 10000L;
            UsageEvents events = usm.queryEvents(start, end);
            if (events == null) return;
            UsageEvents.Event ev = new UsageEvents.Event();
            String fgPkg = null;
            while (events.hasNextEvent()) {
                events.getNextEvent(ev);
                if (ev.getEventType() == UsageEvents.Event.ACTIVITY_RESUMED) {
                    fgPkg = ev.getPackageName();
                }
            }
            if (fgPkg == null || fgPkg.equals(lastPkg)) return;
            lastPkg = fgPkg;

            String pLow = fgPkg.toLowerCase(Locale.US);
            if ("com.studyyaar.app".equals(fgPkg) || pLow.contains("launcher") || pLow.contains(".home")) {
                emit(fgPkg, "", "undefined", true);
                return;
            }
            if (fgPkg.startsWith("com.android.systemui")) return;

            AppMeta meta = getMeta(ctx, fgPkg);
            emit(fgPkg, meta.label, meta.category, false);
        } catch (Exception ignored) {}
    }

    // System-accurate today's app usage stats for built-in Screen Time Monitoring
    public static String queryTodayUsageJson(Context ctx) {
        if (!hasUsagePermission(ctx)) return "[]";
        try {
            UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return "[]";
            Calendar cal = Calendar.getInstance();
            cal.set(Calendar.HOUR_OF_DAY, 0);
            cal.set(Calendar.MINUTE, 0);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            long startOfDay = cal.getTimeInMillis();
            long now = System.currentTimeMillis();

            Map<String, UsageStats> map = usm.queryAndAggregateUsageStats(startOfDay, now);
            if (map == null || map.isEmpty()) return "[]";

            JSONArray arr = new JSONArray();
            for (Map.Entry<String, UsageStats> e : map.entrySet()) {
                String pkg = e.getKey();
                UsageStats us = e.getValue();
                if (pkg == null || us == null) continue;
                long ms = us.getTotalTimeInForeground();
                if (ms < 1000L) continue;
                String pLow = pkg.toLowerCase(Locale.US);
                if ("com.studyyaar.app".equals(pkg)
                        || pLow.contains("launcher")
                        || pLow.contains(".home")
                        || pLow.startsWith("com.android.systemui")
                        || pLow.equals("android")) {
                    continue;
                }
                AppMeta meta = getMeta(ctx, pkg);
                JSONObject o = new JSONObject();
                o.put("pkg", pkg);
                o.put("site", meta.label);
                o.put("appCategory", meta.category);
                o.put("seconds", (int) (ms / 1000L));
                arr.put(o);
            }
            return arr.toString();
        } catch (Exception e) {
            return "[]";
        }
    }

    private static void emit(String pkg, String site, String appCategory, boolean isNeutral) {
        try {
            JSONObject o = new JSONObject();
            o.put("pkg", pkg);
            o.put("site", site);
            o.put("appCategory", appCategory);
            o.put("isNeutral", isNeutral);
            TimerBridgeBus.publishMonitorEvent(o.toString());
        } catch (Exception ignored) {}
    }

    private static String fallbackName(String pkg) {
        int idx = pkg.lastIndexOf('.');
        String tail = idx >= 0 && idx + 1 < pkg.length() ? pkg.substring(idx + 1) : pkg;
        if (tail.isEmpty()) return pkg;
        return Character.toUpperCase(tail.charAt(0)) + tail.substring(1);
    }
}
