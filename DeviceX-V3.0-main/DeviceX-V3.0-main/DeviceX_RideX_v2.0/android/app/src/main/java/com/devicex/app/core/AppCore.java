package com.devicex.app.core;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Everything the screens can ask for. The screens call call(method, json) and get answers as events. */
public final class AppCore implements DeviceLink.CanSink, SimEngine.Sink {
    public interface Platform {
        String pref(String key); void setPref(String key, String value);
        void bluetooth(String action);
        void pickFirmware(); void vibrate(int ms); void share(String title, String text); String info(); void keepScreen(boolean on);
    }
    public interface CanStore {
        long startSession(String name, String condition, String notes, int bitrate, String sourceMode);
        void pauseSession(boolean paused);
        void stopSession();
        void enqueue(long tsMs, long canId, int flags, int dlc, byte[] data, String sourceMode);
        Map<String, Object> getRecordingStats();
        List<Map<String, Object>> listSessions();
        List<Map<String, Object>> queryFrames(long sessionId, long filterCanId, int limit, int offset);
        void deleteSession(long sessionId);
        String exportSessionText(long sessionId, String format, long filterCanId);
    }

    private final DeviceLink.Listener out;
    private final Platform os;
    public final DeviceLink link;
    public final CanAnalyzer analyzer = new CanAnalyzer();
    public final SimEngine sim;
    private CanStore canStore;
    private volatile OtaPackage pkg;
    private volatile String manifestUrl, manifestSha;
    private volatile boolean replaying = false;
    private Thread replayThread;

    public AppCore(DeviceLink.Listener l, Platform p, DeviceLink.Keys k, DeviceLink.Maker m) {
        out = l; os = p;
        link = new DeviceLink(l, k, m);
        link.setCanSink(this);
        sim = new SimEngine(this);
    }

    public void setCanStore(CanStore store) { this.canStore = store; }

    @Override public void onCanBatch(List<Map<String, Object>> frames) {
        if (replaying) return;
        processCanFrames(frames, "LIVE");
    }

    @Override public void onSimEvent(String type, Map<String, Object> data) {
        out.on(type, data);
    }

    @Override public void onSimCanFrames(List<Map<String, Object>> frames) {
        if (replaying) return;
        processCanFrames(frames, "SIMULATED");
    }

    private void processCanFrames(List<Map<String, Object>> frames, String mode) {
        List<Map<String, Object>> uiFrames = new ArrayList<Map<String, Object>>(frames.size());
        for (int i = 0; i < frames.size(); i++) {
            Map<String, Object> fm = frames.get(i);
            long ts = ((Number) fm.get("ts")).longValue();
            long id = ((Number) fm.get("id")).longValue();
            boolean ext = Boolean.TRUE.equals(fm.get("ext"));
            int dlc = ((Number) fm.get("dlc")).intValue();
            byte[] raw = (byte[]) fm.get("raw");
            analyzer.feed(ts, id, ext, dlc, raw);
            if (canStore != null) {
                canStore.enqueue(ts, id, ext ? 1 : 0, dlc, raw, mode);
            }
            Map<String, Object> clean = Json.o("ts", ts, "id", id, "hexId", fm.get("hexId"),
                "ext", ext, "dlc", dlc, "hex", fm.get("hex"), "mode", mode);
            if (raw != null) {
                List<Integer> bytes = new ArrayList<Integer>(8);
                for (int b = 0; b < 8; b++) bytes.add(b < raw.length ? (raw[b] & 0xFF) : 0);
                clean.put("b", bytes);
            }
            uiFrames.add(clean);
        }
        out.on("canFrames", Json.o("mode", mode, "frames", uiFrames));
    }

    public String call(String method, String json) {
        try { return run(method, Json.parse(json)); }
        catch (RuntimeException e) { out.on("toast", Json.o("text", "Action failed: " + e.getMessage(), "bad", true)); return ""; }
    }
    private static int n(Map<String, Object> a, String k) { Object v = a.get(k); if (!(v instanceof Number)) throw new IllegalArgumentException(k + " is missing"); return ((Number) v).intValue(); }
    private static long nl(Map<String, Object> a, String k) { Object v = a.get(k); if (!(v instanceof Number)) throw new IllegalArgumentException(k + " is missing"); return ((Number) v).longValue(); }
    private static double nd(Map<String, Object> a, String k) { Object v = a.get(k); if (!(v instanceof Number)) throw new IllegalArgumentException(k + " is missing"); return ((Number) v).doubleValue(); }
    private static int scaled(Map<String, Object> a, String k, int f) { return (int) Math.round(((Number) a.get(k)).doubleValue() * f); }

    private String run(String m, Map<String, Object> a) {
        if (m.equals("hold")) { if (!sim.isRunning()) link.hold(n(a, "id"), n(a, "hid")); }
        else if (m.equals("cmd")) {
            int id = n(a, "id");
            if (sim.isRunning()) sim.command(id);
            else link.command(id, new byte[0]);
        }
        else if (m.equals("canStart")) {
            int br = a.containsKey("br") ? n(a, "br") : 2;
            if (sim.isRunning()) { sim.setBitrate(br); sim.command(Ids.C_CAN_START); }
            else link.command(Ids.C_CAN_START, new byte[]{(byte) br});
        }
        else if (m.equals("canStop")) {
            if (sim.isRunning()) sim.command(Ids.C_CAN_STOP);
            else link.command(Ids.C_CAN_STOP, new byte[0]);
        }
        else if (m.equals("canBitrate")) {
            int br = n(a, "br");
            if (sim.isRunning()) sim.setBitrate(br);
            else link.command(Ids.C_CAN_SET_BITRATE, new byte[]{(byte) br});
        }
        else if (m.equals("canAutoDetect")) {
            if (!sim.isRunning()) link.command(Ids.C_CAN_AUTODETECT, new byte[0]);
        }
        else if (m.equals("canClearStats")) { analyzer.clear(); return "ok"; }
        else if (m.equals("canSummary")) { return Json.write(Json.o("ids", analyzer.summaryList())); }
        else if (m.equals("secConfig")) {
            byte[] p = new Frames.Out().u16(scaled(a, "tiltDeg", 10)).u16(n(a, "debounceMs"))
                .u16(n(a, "pulseMs")).u16(n(a, "cooldownMs")).u8(n(a, "maxRepeats"))
                .u8(Boolean.TRUE.equals(a.get("hornVerified")) ? 1 : 0).get();
            if (!sim.isRunning()) link.command(Ids.C_SEC_SET_CONFIG, p);
        }
        else if (m.equals("simStart")) { sim.start(); }
        else if (m.equals("simStop")) { sim.stop(); }
        else if (m.equals("simTilt")) { sim.setTilt(nd(a, "roll"), nd(a, "pitch")); }
        else if (m.equals("simImu")) { sim.setImuOk(Boolean.TRUE.equals(a.get("ok"))); }
        else if (m.equals("recStart")) {
            if (canStore == null) return "";
            String mode = sim.isRunning() ? "SIMULATED" : "LIVE";
            long sid = canStore.startSession(Json.text(a, "name"), Json.text(a, "condition"), Json.text(a, "notes"),
                a.containsKey("bitrate") ? n(a, "bitrate") : 500000, mode);
            return Json.write(Json.o("sessionId", sid));
        }
        else if (m.equals("recPause")) { if (canStore != null) canStore.pauseSession(Boolean.TRUE.equals(a.get("paused"))); }
        else if (m.equals("recStop")) { if (canStore != null) canStore.stopSession(); }
        else if (m.equals("recStats")) { return canStore == null ? "{}" : Json.write(canStore.getRecordingStats()); }
        else if (m.equals("recSessions")) { return canStore == null ? "{\"sessions\":[]}" : Json.write(Json.o("sessions", canStore.listSessions())); }
        else if (m.equals("recFrames")) {
            if (canStore == null) return "{\"frames\":[]}";
            long sid = nl(a, "sessionId");
            long fid = a.containsKey("canId") ? nl(a, "canId") : -1;
            int lim = a.containsKey("limit") ? n(a, "limit") : 200;
            int off = a.containsKey("offset") ? n(a, "offset") : 0;
            return Json.write(Json.o("frames", canStore.queryFrames(sid, fid, lim, off)));
        }
        else if (m.equals("recDelete")) { if (canStore != null) canStore.deleteSession(nl(a, "sessionId")); }
        else if (m.equals("recExport")) {
            if (canStore == null) return "";
            long sid = nl(a, "sessionId");
            String fmt = Json.text(a, "format");
            long fid = a.containsKey("canId") ? nl(a, "canId") : -1;
            String txt = canStore.exportSessionText(sid, fmt, fid);
            if (txt != null && !txt.isEmpty()) os.share("CAN Recording Session " + sid, txt);
        }
        else if (m.equals("replayStart")) {
            if (canStore != null) startReplay(nl(a, "sessionId"));
        }
        else if (m.equals("replayStop")) { stopReplay(); }
        else if (m.equals("pattern")) link.command(Ids.C_CUSTOM_START, new Frames.Out().u8(n(a, "hz")).u16(n(a, "dur")).u16(n(a, "delay")).u8(n(a, "mask")).get());
        else if (m.equals("releaseAll")) { if (!sim.isRunning()) link.releaseAll(); }
        else if (m.equals("connect")) { sim.stop(); link.connect(Json.text(a, "addr"), Json.text(a, "name"), Json.text(a, "pw")); }
        else if (m.equals("disconnect")) { sim.stop(); link.disconnect(); }
        else if (m.equals("retry")) link.retryNow();
        else if (m.equals("logout")) link.logout();
        else if (m.equals("setPassword")) link.setPassword(Json.text(a, "pw"));
        else if (m.equals("setName")) link.simple(Ids.T_SET_NAME, new Frames.Out().str(Json.text(a, "name")).get(), "SET_NAME");
        else if (m.equals("cal")) link.simple(Ids.T_CAL, new byte[]{(byte) n(a, "op")}, "CAL");
        else if (m.equals("diag")) link.diag();
        else if (m.equals("log")) link.simple(Ids.T_GET_LOG, new byte[0], "GET_LOG");
        else if (m.equals("setConfig")) link.simple(Ids.T_SET_CONFIG, new Frames.Out().u8(n(a, "telemHz")).u16(n(a, "ignMax")).u16(n(a, "hornMax")).u8(n(a, "hornGap")).u8(n(a, "linkPolicy")).u8(n(a, "fallDeg"))
            .u8(scaled(a, "impact", 10)).u8(scaled(a, "brake", 100)).u8(scaled(a, "vib", 100)).u8(n(a, "tiltDeg")).u8(n(a, "patHz")).u16(n(a, "patDur")).u16(n(a, "patDelay")).u8(n(a, "patMask")).u8(n(a, "devIndex")).get(), "SET_CONFIG");
        else if (m.equals("bt")) os.bluetooth(Json.text(a, "do"));
        else if (m.equals("get")) { String v = os.pref(Json.text(a, "k")); return v == null ? "" : v; }
        else if (m.equals("set")) os.setPref(Json.text(a, "k"), Json.text(a, "v"));
        else if (m.equals("vibrate")) os.vibrate(n(a, "ms"));
        else if (m.equals("share")) os.share(Json.text(a, "title"), Json.text(a, "text"));
        else if (m.equals("keepScreen")) os.keepScreen(Boolean.TRUE.equals(a.get("on")));
        else if (m.equals("info")) return os.info();
        else if (m.equals("otaPick")) os.pickFirmware();
        else if (m.equals("otaCheck")) check(Json.text(a, "url"));
        else if (m.equals("otaDownload")) download();
        else if (m.equals("otaStart")) { if (pkg == null) ota("failed", 0, "Choose a firmware file first"); else link.startOta(pkg); }
        else if (m.equals("otaAbort")) link.abortOta();
        else throw new IllegalArgumentException("unknown action " + m);
        return "";
    }

    private void startReplay(final long sessionId) {
        stopReplay();
        replaying = true;
        analyzer.clear();
        replayThread = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    int offset = 0;
                    out.on("replayState", Json.o("active", true, "sessionId", sessionId));
                    while (replaying) {
                        List<Map<String, Object>> rows = canStore.queryFrames(sessionId, -1, 100, offset);
                        if (rows.isEmpty()) break;
                        List<Map<String, Object>> ui = new ArrayList<Map<String, Object>>(rows.size());
                        for (int i = 0; i < rows.size() && replaying; i++) {
                            Map<String, Object> row = rows.get(i);
                            long ts = ((Number) row.get("ts")).longValue();
                            long id = ((Number) row.get("id")).longValue();
                            int fl = ((Number) row.get("flags")).intValue();
                            int dlc = ((Number) row.get("dlc")).intValue();
                            String hex = (String) row.get("hex");
                            byte[] raw = parseHexBytes(hex);
                            analyzer.feed(ts, id, (fl & 1) != 0, dlc, raw);
                            Map<String, Object> fm = Json.o("ts", ts, "id", id, "hexId", String.format("0x%03X", id),
                                "ext", (fl & 1) != 0, "dlc", dlc, "hex", hex, "mode", "REPLAY");
                            List<Integer> bytes = new ArrayList<Integer>(8);
                            for (int b = 0; b < 8; b++) bytes.add(raw[b] & 0xFF);
                            fm.put("b", bytes);
                            ui.add(fm);
                        }
                        if (!ui.isEmpty()) out.on("canFrames", Json.o("mode", "REPLAY", "frames", ui));
                        offset += rows.size();
                        Thread.sleep(150);
                    }
                } catch (InterruptedException ignored) {
                } finally {
                    replaying = false;
                    out.on("replayState", Json.o("active", false, "sessionId", sessionId));
                }
            }
        }, "dx-replay");
        replayThread.setDaemon(true);
        replayThread.start();
    }

    private void stopReplay() {
        replaying = false;
        if (replayThread != null) { replayThread.interrupt(); replayThread = null; }
    }

    private static byte[] parseHexBytes(String hex) {
        byte[] out = new byte[8];
        if (hex == null || hex.isEmpty()) return out;
        String[] parts = hex.trim().split("\\s+");
        for (int i = 0; i < parts.length && i < 8; i++) {
            try { out[i] = (byte) Integer.parseInt(parts[i], 16); } catch (NumberFormatException ignored) {}
        }
        return out;
    }

    private void ota(String phase, int pct, String text) { out.on("ota", Json.o("phase", phase, "pct", pct, "text", text)); }
    public void firmwareChosen(byte[] f) {
        try { pkg = null; OtaPackage p = new OtaPackage(f); pkg = p; out.on("otaFile", Json.o("version", p.version(), "size", p.imageLen)); ota("ready", 0, "Firmware " + p.version() + " is genuine and ready to install"); }
        catch (RuntimeException e) { ota("failed", 0, e.getMessage()); }
    }
    private void check(final String url) {
        ota("check", 0, "Looking for updates");
        bg(new Job() { public void run() throws IOException {
            Map<String, Object> m = Json.parse(new String(fetch(url, 65536, false), java.nio.charset.StandardCharsets.UTF_8));
            String v = Json.text(m, "version"), u = Json.text(m, "url"); if (v == null || u == null) throw new IOException("The update information file is not valid");
            OtaPackage.parse(v); manifestUrl = new URL(new URL(url), u).toString(); manifestSha = Json.text(m, "sha256");
            out.on("otaInfo", Json.o("version", v, "notes", Json.text(m, "notes"))); ota("checked", 0, "Latest version is " + v);
        } });
    }
    private void download() {
        if (manifestUrl == null) { ota("failed", 0, "Check for updates first"); return; }
        bg(new Job() { public void run() throws IOException {
            byte[] f = fetch(manifestUrl, 4 << 20, true);
            if (manifestSha != null && !manifestSha.equalsIgnoreCase(Crypto.hex(Crypto.sha256(f, 0, f.length)))) throw new IOException("Downloaded file is damaged");
            firmwareChosen(f);
        } });
    }
    private interface Job { void run() throws IOException; }
    private void bg(final Job j) { new Thread(new Runnable() { public void run() { try { j.run(); } catch (IOException e) { ota("failed", 0, e.getMessage()); } catch (RuntimeException e) { ota("failed", 0, "The update information file is not valid"); } } }, "dx-net").start(); }
    private byte[] fetch(String url, int max, boolean progress) throws IOException {
        if (url == null || !url.startsWith("https://")) throw new IOException("The update address must start with https://");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(); c.setConnectTimeout(10000); c.setReadTimeout(15000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("Update server answered " + c.getResponseCode());
            int len = c.getContentLength(); InputStream in = c.getInputStream(); ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] k = new byte[16384]; int r, last = -1;
            while ((r = in.read(k)) > 0) { b.write(k, 0, r); if (b.size() > max) throw new IOException("Update file is too large"); if (progress && len > 0) { int p = (int) (100L * b.size() / len); if (p != last) ota("download", last = p, "Downloading firmware"); } }
            return b.toByteArray();
        } finally { c.disconnect(); }
    }
}
