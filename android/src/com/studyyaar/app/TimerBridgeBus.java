package com.studyyaar.app;

public final class TimerBridgeBus {
    public interface StringListener { void onEvent(String payload); }

    public static volatile String lastOverlayJson = "{}";
    public static volatile String lastMonitorJson = "";
    public static volatile StringListener onCommand = null;
    public static volatile StringListener onOverlayState = null;
    public static volatile StringListener onMonitorEvent = null;
    public static volatile StringListener onOverlayMonitor = null;
    public static volatile StringListener onScheduleTrigger = null;

    public static void publishOverlayJson(String json) {
        lastOverlayJson = json;
        StringListener l = onOverlayState;
        if (l != null) l.onEvent(json);
    }

    public static void sendScheduleTrigger(String slotId) {
        StringListener l = onScheduleTrigger;
        if (l != null) l.onEvent(slotId);
    }

    public static void sendCommand(String cmd) {
        StringListener l = onCommand;
        if (l != null) l.onEvent(cmd);
    }

    public static void publishMonitorEvent(String json) {
        lastMonitorJson = json != null ? json : "";
        StringListener ol = onOverlayMonitor;
        if (ol != null) ol.onEvent(json);
        StringListener l = onMonitorEvent;
        if (l != null) l.onEvent(json);
    }
}
