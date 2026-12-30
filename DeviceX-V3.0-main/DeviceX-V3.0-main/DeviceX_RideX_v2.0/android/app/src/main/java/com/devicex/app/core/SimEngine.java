package com.devicex.app.core;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Built-in offline Simulation Mode for DeviceX RideX v2.0.
 * Generates clearly labelled SIMULATED telemetry, relays, MPU6050 (0x70),
 * security tilt events, and FICTIONAL/TEST CAN datasets (never real NS400Z data).
 */
public final class SimEngine {
    public interface Sink {
        void onSimEvent(String type, Map<String, Object> data);
        void onSimCanFrames(List<Map<String, Object>> frames);
    }

    private final Sink sink;
    private volatile boolean running = false;
    private volatile boolean canRunning = true;
    private volatile int bitrate = 500000;
    private volatile boolean locked = false;
    private volatile double refRoll = 0, refPitch = 0;
    private volatile double simRoll = 0, simPitch = 0;
    private volatile boolean imuOk = true;
    private volatile boolean hornVerified = false;
    private volatile int relayMask = 0;
    private volatile int alarmState = 0;
    private volatile long alarmCount = 0;
    private volatile long rxCount = 0;
    private volatile int tickPhase = 0;
    private Thread thread;

    public SimEngine(Sink sink) { this.sink = sink; }

    public boolean isRunning() { return running; }

    public synchronized void start() {
        if (running) return;
        running = true;
        emitState();
        thread = new Thread(new Runnable() {
            @Override public void run() { loop(); }
        }, "dx-sim");
        thread.setDaemon(true);
        thread.start();
    }

    public synchronized void stop() {
        running = false;
        if (thread != null) { thread.interrupt(); thread = null; }
        sink.onSimEvent("state", Json.o("st", "DISCONNECTED", "note", "Simulation stopped", "name", "DeviceX-RideX-SIM",
            "addr", "SIM:00:00:00", "uid", "SIM001", "fw", "2.0.0-SIM", "slot", 1, "auth", false, "want", false, "retry", 0, "sim", true));
    }

    public void setTilt(double roll, double pitch) { simRoll = roll; simPitch = pitch; }
    public void setImuOk(boolean ok) { imuOk = ok; }

    public void command(int id) {
        if (!running) return;
        if (id >= Ids.C_MAIN_ON && id <= Ids.C_R_IND_OFF) {
            int r = (id - 1) / 2;
            boolean on = (id & 1) == 1;
            if (on) relayMask |= (1 << r); else relayMask &= ~(1 << r);
        } else if (id == Ids.C_QUICK_START) {
            relayMask |= (1 << 0) | (1 << 1);
        } else if (id == Ids.C_ALL_OFF) {
            relayMask = 0;
        } else if (id == Ids.C_HAZARD_ON) {
            relayMask |= (1 << 9) | (1 << 10);
        } else if (id == Ids.C_HAZARD_OFF) {
            relayMask &= ~((1 << 9) | (1 << 10));
        } else if (id == Ids.C_LOCK) {
            if (!imuOk) {
                sink.onSimEvent("toast", Json.o("text", "SIMULATED: Lock failed - IMU unavailable", "bad", true));
                return;
            }
            relayMask = 0;
            locked = true;
            refRoll = simRoll;
            refPitch = simPitch;
            alarmState = 0;
            sink.onSimEvent("event", Json.o("id", Ids.V_LOCKED, "text", "[SIM] Locked (ref saved)", "old", false));
        } else if (id == Ids.C_UNLOCK) {
            locked = false;
            alarmState = 0;
            sink.onSimEvent("event", Json.o("id", Ids.V_UNLOCKED, "text", "[SIM] Unlocked", "old", false));
        } else if (id == Ids.C_SEC_ALARM_ACK) {
            alarmState = 0;
        } else if (id == Ids.C_CAN_START) {
            canRunning = true;
        } else if (id == Ids.C_CAN_STOP) {
            canRunning = false;
        } else if (id >= Ids.C_MODE_12A && id <= Ids.C_MODE_FJ_CUSTOM) {
            relayMask = (relayMask & 0x1F) | (1 << 7) | (1 << 8);
            if (id == Ids.C_MODE_12B || id == Ids.C_MODE_34 || id == Ids.C_MODE_SYNC) relayMask |= (1 << 5);
            if (id == Ids.C_MODE_SYNC || id == Ids.C_MODE_ALTER) relayMask |= (1 << 6);
        }
        emitRelay();
        emitSec();
    }

    public void setBitrate(int brIdx) {
        int[] brs = {125000, 250000, 500000, 1000000};
        if (brIdx >= 0 && brIdx < brs.length) bitrate = brs[brIdx];
        emitCanStats();
    }

    private void loop() {
        while (running) {
            try {
                tickPhase++;
                long now = System.currentTimeMillis();
                // Check simulated security tilt
                double rel = Math.hypot(simRoll - refRoll, simPitch - refPitch);
                if (locked && imuOk && rel >= 5.0 && alarmState == 0) {
                    alarmState = 1;
                    alarmCount++;
                    sink.onSimEvent("event", Json.o("id", Ids.V_SEC_ALARM, "text", "[SIM] Tilt alarm triggered (" + Math.round(rel * 10) / 10.0 + "°)", "old", false));
                }
                if (tickPhase % 2 == 0) emitTelemetry(now);
                if (tickPhase % 5 == 0) { emitSec(); emitCanStats(); }
                if (canRunning) emitSimCanFrames(now);
                Thread.sleep(100);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    private void emitState() {
        sink.onSimEvent("state", Json.o("st", "CONNECTED", "note", "SIMULATED MODE", "name", "DeviceX-RideX-SIM",
            "addr", "SIM:00:00:00", "uid", "SIM001", "fw", "2.0.0-SIM", "slot", 1, "auth", true, "want", false, "retry", 0, "sim", true));
        emitRelay();
        emitSec();
        emitCanStats();
    }

    private void emitRelay() {
        sink.onSimEvent("relay", Json.o("mask", relayMask, "armed", false, "locked", locked, "pat", false, "ota", false,
            "mustChange", false, "hazard", false, "patMask", 0, "armLeft", 0, "sim", true));
    }

    private void emitSec() {
        double rel = locked ? Math.hypot(simRoll - refRoll, simPitch - refPitch) : 0.0;
        int prot = !locked ? 0 : (imuOk ? 1 : 2);
        sink.onSimEvent("sec", Json.o("locked", locked, "prot", prot, "alarm", alarmState, "refValid", locked,
            "hornVerified", hornVerified, "refRoll", refRoll, "refPitch", refPitch, "relAngle", Math.round(rel * 100.0) / 100.0,
            "alarmCount", alarmCount, "sim", true));
    }

    private void emitCanStats() {
        sink.onSimEvent("canStats", Json.o("state", canRunning ? 1 : 0, "bitrate", bitrate, "listenOnly", true,
            "autoDetect", -1, "rxFrames", rxCount, "rxExt", 0, "rxErr", 0, "txErr", 0, "busErr", 0, "dropped", 0, "sim", true));
    }

    private void emitTelemetry(long now) {
        double vib = 0.03 + 0.01 * Math.sin(tickPhase * 0.4);
        sink.onSimEvent("telemetry", Json.o("seq", tickPhase, "ms", now, "valid", imuOk ? 0 : 4, "flags", 0,
            "roll", simRoll, "pitch", simPitch, "total", Math.hypot(simRoll, simPitch),
            "ax", 0.01, "ay", 0.0, "az", 1.0, "gx", 0.1, "gy", -0.1, "gz", 0.0,
            "lon", 0.0, "lat", 0.0, "vib", vib, "temp", 32.5, "peak", 1.05, "sim", true));
    }

    private void emitSimCanFrames(long now) {
        // FICTIONAL / TEST CAN DATASET ONLY - NOT REAL NS400Z DATA
        List<Map<String, Object>> batch = new ArrayList<Map<String, Object>>(4);
        int rpm = (int) (1450 + 350 * Math.sin(tickPhase * 0.15));
        int spd = (int) Math.max(0, 38 + 18 * Math.sin(tickPhase * 0.08));
        int ctr = tickPhase & 0x0F;

        batch.add(frame(now, 0x110, new int[]{(rpm >> 8) & 0xFF, rpm & 0xFF, (tickPhase * 3) & 0x7F, ctr, 0, 0, 0, (ctr ^ 0xA5) & 0xFF}));
        batch.add(frame(now, 0x220, new int[]{spd, 0, 0, 0, (relayMask & 0xFF), ((relayMask >> 8) & 0xFF), ctr, 0}));
        if (tickPhase % 5 == 0) {
            batch.add(frame(now, 0x330, new int[]{78 + (tickPhase % 5), 65, 128, 0, 0, 0, 0, 0}));
        }
        rxCount += batch.size();
        sink.onSimCanFrames(batch);
    }

    private static Map<String, Object> frame(long ts, long id, int[] b) {
        StringBuilder hex = new StringBuilder();
        byte[] raw = new byte[8];
        for (int i = 0; i < 8; i++) {
            raw[i] = (byte) (b[i] & 0xFF);
            if (i > 0) hex.append(' ');
            hex.append(String.format("%02X", raw[i] & 0xFF));
        }
        Map<String, Object> m = new HashMap<String, Object>();
        m.put("ts", ts);
        m.put("id", id);
        m.put("hexId", String.format("0x%03X", id));
        m.put("ext", false);
        m.put("dlc", 8);
        m.put("hex", hex.toString());
        m.put("raw", raw);
        m.put("sim", true);
        return m;
    }
}
